use encoding_rs::{GB18030, UTF_16BE, UTF_16LE, UTF_8};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePayload {
    pub path: String,
    pub name: String,
    pub content: String,
    pub encoding: String,
    pub line_ending: String,
    pub is_binary: bool,
    pub size_bytes: u64,
    pub readonly: bool,
    pub exists: bool,
    pub mtime_ms: Option<u64>,
}

fn detect_line_ending(text: &str) -> String {
    let mut crlf = 0usize;
    let mut lf = 0usize;
    let mut cr = 0usize;
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\r' {
            if i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                crlf += 1;
                i += 2;
                continue;
            } else {
                cr += 1;
            }
        } else if bytes[i] == b'\n' {
            lf += 1;
        }
        i += 1;
    }
    if crlf > 0 && crlf >= lf && crlf >= cr {
        "CRLF".to_string()
    } else if cr > 0 && cr > lf {
        "CR".to_string()
    } else {
        "LF".to_string()
    }
}

fn normalize_to_lf(text: &str) -> String {
    if !text.contains('\r') {
        return text.to_string();
    }
    text.replace("\r\n", "\n").replace('\r', "\n")
}

fn apply_line_ending(content_lf: &str, line_ending: &str) -> String {
    let normalized = normalize_to_lf(content_lf);
    match line_ending {
        "CRLF" => normalized.replace('\n', "\r\n"),
        "CR" => normalized.replace('\n', "\r"),
        _ => normalized,
    }
}

fn is_probably_binary(bytes: &[u8]) -> bool {
    if bytes.is_empty() {
        return false;
    }
    // Check UTF-16 BOM first — UTF-16 contains NUL bytes legitimately
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return false;
    }
    let sample_len = bytes.len().min(8192);
    bytes[..sample_len].contains(&0)
}

fn decode_bytes(bytes: &[u8]) -> (String, String) {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        let (cow, _, _) = UTF_8.decode(&bytes[3..]);
        return (cow.into_owned(), "UTF-8 BOM".to_string());
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let (cow, _, _) = UTF_16LE.decode(&bytes[2..]);
        return (cow.into_owned(), "UTF-16LE".to_string());
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let (cow, _, _) = UTF_16BE.decode(&bytes[2..]);
        return (cow.into_owned(), "UTF-16BE".to_string());
    }
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return (utf8.to_string(), "UTF-8".to_string());
    }
    // Fallback to GB18030 for legacy CJK text files
    let (cow, _, had_errors) = GB18030.decode(bytes);
    if !had_errors {
        return (cow.into_owned(), "GB18030".to_string());
    }
    (
        String::from_utf8_lossy(bytes).into_owned(),
        "UTF-8 (lossy)".to_string(),
    )
}

pub fn read_file_payload(path_str: &str) -> Result<FilePayload, String> {
    let path = Path::new(path_str);
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path_str.to_string());

    if !path.exists() {
        return Ok(FilePayload {
            path: path_str.to_string(),
            name,
            content: String::new(),
            encoding: "UTF-8".to_string(),
            line_ending: "LF".to_string(),
            is_binary: false,
            size_bytes: 0,
            readonly: false,
            exists: false,
            mtime_ms: None,
        });
    }

    let metadata = fs::metadata(path).map_err(|e| format!("Failed to stat {}: {}", path_str, e))?;
    let size_bytes = metadata.len();
    let readonly = metadata.permissions().readonly();
    let mtime_ms = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64);

    let bytes = fs::read(path).map_err(|e| format!("Failed to read {}: {}", path_str, e))?;
    if is_probably_binary(&bytes) {
        return Ok(FilePayload {
            path: path_str.to_string(),
            name,
            content: String::new(),
            encoding: "Binary".to_string(),
            line_ending: "LF".to_string(),
            is_binary: true,
            size_bytes,
            readonly,
            exists: true,
            mtime_ms,
        });
    }

    let (decoded, encoding) = decode_bytes(&bytes);
    let line_ending = detect_line_ending(&decoded);
    let content = normalize_to_lf(&decoded);

    Ok(FilePayload {
        path: path_str.to_string(),
        name,
        content,
        encoding,
        line_ending,
        is_binary: false,
        size_bytes,
        readonly,
        exists: true,
        mtime_ms,
    })
}

pub fn write_file_content(
    path_str: &str,
    content_lf: &str,
    line_ending: &str,
    encoding: &str,
) -> Result<u64, String> {
    let text = apply_line_ending(content_lf, line_ending);
    let mut output: Vec<u8> = Vec::new();

    match encoding {
        "UTF-8 BOM" => {
            output.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            output.extend_from_slice(text.as_bytes());
        }
        "GB18030" => {
            let (encoded, _, _) = GB18030.encode(&text);
            output.extend_from_slice(&encoded);
        }
        "UTF-16LE" => {
            output.extend_from_slice(&[0xFF, 0xFE]);
            for u in text.encode_utf16() {
                output.extend_from_slice(&u.to_le_bytes());
            }
        }
        "UTF-16BE" => {
            output.extend_from_slice(&[0xFE, 0xFF]);
            for u in text.encode_utf16() {
                output.extend_from_slice(&u.to_be_bytes());
            }
        }
        _ => {
            output.extend_from_slice(text.as_bytes());
        }
    }

    fs::write(path_str, &output).map_err(|e| format!("Failed to write {}: {}", path_str, e))?;

    let mtime_ms = fs::metadata(path_str)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    Ok(mtime_ms)
}

/// Opens the OS file manager and highlights/selects the target file (or its parent directory).
pub fn reveal_in_file_manager(path_str: &str) -> Result<(), String> {
    let path = Path::new(path_str);
    let target = if path.exists() {
        path.to_path_buf()
    } else if let Some(parent) = path.parent().filter(|p| p.exists()) {
        parent.to_path_buf()
    } else {
        return Err(format!("Path does not exist: {}", path_str));
    };

    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        if target.is_file() {
            cmd.arg("-R");
        }
        cmd.arg(&target)
            .spawn()
            .map_err(|e| format!("Failed to reveal in Finder: {}", e))?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("explorer");
        if target.is_file() {
            cmd.arg(format!("/select,{}", target.to_string_lossy()));
        } else {
            cmd.arg(&target);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to reveal in Explorer: {}", e))?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if target.is_dir() {
            target
        } else {
            target.parent().unwrap_or(&target).to_path_buf()
        };
        Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {}", e))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_line_ending_detection_and_roundtrip() {
        assert_eq!(detect_line_ending("a\r\nb\r\nc"), "CRLF");
        assert_eq!(detect_line_ending("a\nb\nc"), "LF");
        assert_eq!(apply_line_ending("a\nb\nc", "CRLF"), "a\r\nb\r\nc");
    }

    #[test]
    fn test_binary_detection() {
        assert!(is_probably_binary(&[0x89, 0x50, 0x4E, 0x47, 0x00, 0x01]));
        assert!(!is_probably_binary("hello 世界\n".as_bytes()));
    }
}
