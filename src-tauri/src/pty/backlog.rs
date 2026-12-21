//! A replay starts in the modes in effect just before its first byte. A TUI
//! may enable mouse reporting and the alternate screen just once, then print
//! many megabytes. Losing either changes where xterm sends the wheel.

use super::BACKLOG;
use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
pub struct ScrollModes {
    alternate: u16,
    mouse: u16,
    encoding: u16,
    application_cursor: bool,
}

// Follow xterm's mode groups. Resetting any mouse tracking protocol
// disables tracking altogether, for instance.
impl vte::Perform for ScrollModes {
    fn esc_dispatch(&mut self, intermediates: &[u8], ignore: bool, byte: u8) {
        if !ignore && intermediates.is_empty() && byte == b'c' {
            *self = Self::default(); // RIS
        }
    }

    fn csi_dispatch(&mut self, params: &vte::Params, intermediates: &[u8], ignore: bool, action: char) {
        if ignore {
            return;
        }
        let set = match (intermediates, action) {
            (b"?", 'h') => true,
            (b"?", 'l') => false,
            (b"!", 'p') => {
                self.application_cursor = false; // DECSTR
                return;
            }
            _ => return,
        };
        for param in params {
            let mode = param[0];
            let value = if set { mode } else { 0 };
            match mode {
                1 => self.application_cursor = set,
                47 | 1047 | 1049 => self.alternate = value,
                9 | 1000 | 1002 | 1003 => self.mouse = value,
                1006 | 1016 => self.encoding = value,
                _ => {}
            }
        }
    }
}

impl ScrollModes {
    /// After a gap even the switch back to a plain shell may have been lost.
    pub fn restore_after_gap(self, bytes: &mut Vec<u8>) {
        bytes.extend_from_slice(b"\x1b[?47;1000;1006;1l");
        self.write_to(bytes);
    }

    fn write_to(self, bytes: &mut Vec<u8>) {
        use std::io::Write;
        for mode in [self.alternate, self.mouse, self.encoding, self.application_cursor as u16] {
            if mode != 0 {
                write!(bytes, "\x1b[?{mode}h").unwrap();
            }
        }
    }
}

#[derive(Default)]
pub struct Backlog {
    pub modes: ScrollModes,
    pub data: Vec<u8>,
}

impl Backlog {
    pub fn append(&mut self, data: &[u8]) {
        self.data.extend_from_slice(data);
        if self.data.len() <= BACKLOG {
            return;
        }
        let excess = self.data.len() - BACKLOG;
        // Prefer a nearby line start, then an escape. A TUI can redraw for
        // megabytes without a newline. Waiting for one could drop it all.
        let nearby = &self.data[excess..excess + 4096];
        let cut = nearby.iter().position(|&b| b == b'\n')
            .map(|i| excess + i + 1)
            .or_else(|| nearby.iter().position(|&b| b == 0x1b).map(|i| excess + i))
            .unwrap_or_else(|| after_control(&self.data, excess));
        vte::Parser::new().advance(&mut self.modes, &self.data[..cut]);
        self.data.drain(..cut);
    }

    pub fn replay(&self) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(self.data.len() + 32);
        self.modes.write_to(&mut bytes);
        bytes.extend_from_slice(&self.data);
        bytes
    }
}

// A cut between ESC and its final byte would lose the mode change from
// both halves. Limit the lookaround for malformed or very long sequences.
fn after_control(data: &[u8], cut: usize) -> usize {
    let start = cut.saturating_sub(128);
    let Some(i) = data[start..cut].iter().rposition(|&b| b == 0x1b) else {
        return cut;
    };
    let esc = start + i;
    if data[esc + 1] != b'[' {
        return cut.max(esc + 2);
    }
    let params = &data[esc + 2..cut + 128];
    let len = params.iter().take_while(|&&b| (0x20..=0x3f).contains(&b)).count();
    if matches!(params.get(len), Some(0x40..=0x7e)) {
        return cut.max(esc + 3 + len);
    }
    cut
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_redraw_without_newlines_can_roll_off_in_the_middle_of_a_mode_change() {
        let mut backlog = Backlog::default();
        backlog.append(b"\x1b[?1;104");
        backlog.append(b"7;1000;1006h");
        backlog.append(&vec![b'x'; BACKLOG - 6]);
        backlog.append(b"\n");
        assert!(backlog.replay().starts_with(b"\x1b[?1047h\x1b[?1000h\x1b[?1006h\x1b[?1hxxx"));
        assert!(backlog.data.len() <= BACKLOG);
    }

    #[test]
    fn the_modes_are_those_at_the_cut_and_resets_clear_them() {
        let mut backlog = Backlog::default();
        backlog.append(b"\x1b[?47;1000;1006h\x1b[?1003h\n");
        let exit = b"\x1b[?1002;1006;47l\n";
        backlog.append(exit);
        backlog.append(&vec![b'x'; BACKLOG - exit.len() - 1]);
        assert!(backlog.replay().starts_with(b"\x1b[?47h\x1b[?1003h\x1b[?1006h\x1b[?1002;1006;47l"));
        backlog.append(b"more");
        assert_eq!(backlog.replay(), backlog.data);
    }
}
