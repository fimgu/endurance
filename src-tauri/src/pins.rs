//! Keep any unavoidable runtime fallback here with its reason and update policy.
//! Endurance currently has none. Discover profiles and models through TARS.

#[cfg(test)]
mod tests {
    use regex::Regex;
    use std::path::{Path, PathBuf};

    fn files(dir: &Path, out: &mut Vec<PathBuf>) {
        for e in std::fs::read_dir(dir).unwrap() {
            let p = e.unwrap().path();
            let name = p.file_name().unwrap().to_string_lossy().to_string();
            if p.is_dir() {
                if name != "node_modules" && name != "tests" {
                    files(&p, out);
                }
            } else if (name.ends_with(".rs") && !name.ends_with("_tests.rs"))
                || (matches!(
                    p.extension().and_then(|ext| ext.to_str()),
                    Some("js" | "jsx" | "ts" | "tsx")
                ) && !name.contains(".test."))
            {
                out.push(p);
            }
        }
    }

    /// Drop `#[cfg(test)]` items by brace counting.
    fn strip_test_blocks(src: &str) -> Vec<(usize, String)> {
        let mut out = vec![];
        let (mut skipping, mut armed, mut depth) = (false, false, 0i64);
        for (i, line) in src.lines().enumerate() {
            if !skipping && line.trim_start().starts_with("#[cfg(test)]") {
                skipping = true;
                armed = false;
                depth = 0;
                continue;
            }
            if skipping {
                for c in line.chars() {
                    match c {
                        '{' => {
                            depth += 1;
                            armed = true;
                        }
                        '}' => depth -= 1,
                        _ => {}
                    }
                }
                if (armed && depth <= 0) || (!armed && line.trim_end().ends_with(';')) {
                    skipping = false;
                }
                continue;
            }
            out.push((i + 1, line.to_string()));
        }
        out
    }

    fn forbidden_literals() -> Regex {
        Regex::new(concat!(
            r"[A-Za-z][\w.-]*/v?\d+\.\d+(?:\.\d+)?", // name/1.2.3 user agents
            r"|client_version=\d[\w.]*",
            r"|\b[a-z][\w-]*:\d+\.\d+",                   // image:tag
            r"|\b(?:claude|gpt|gemini)-[\w.-]*\d[\w.-]*", // model IDs
            r"|\bo\d+-[\w.-]+",                           // the family already contains the number
            r"|\b\d{4}-\d{2}-\d{2}\b",                    // dated API versions / beta flags
        ))
        .unwrap()
    }

    #[test]
    fn rejects_each_kind_of_pin() {
        let pins = forbidden_literals();
        for example in [
            "example/1.2.3",
            "client_version=1",
            "image:1.2",
            "claude-example-1",
            "gpt-example-2",
            "gemini-example-3",
            "o1-example",
            "2026-01-01",
        ] {
            assert!(pins.is_match(example), "missed {example}");
        }
    }

    #[test]
    fn no_stale_pins() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let mut all = vec![];
        files(&root.join("src"), &mut all);
        files(&root.join("../src"), &mut all);
        all.retain(|file| file != &root.join("src/pins.rs"));

        // Check the actual entry points for each language. An unrelated set of
        // files in one tree must never mask a missing tree or extension.
        for required in ["src/main.rs", "../src/main.tsx", "../src/fixtures.ts"] {
            assert!(
                all.contains(&root.join(required)),
                "scanner missed {required}"
            );
        }
        let pins = forbidden_literals();
        let strings = Regex::new(r#""(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`"#).unwrap();
        let mut bad = vec![];
        for f in all {
            let src = std::fs::read_to_string(&f).unwrap();
            for (n, line) in strip_test_blocks(&src) {
                if line.trim_start().starts_with("//") {
                    continue;
                }
                for s in strings.find_iter(&line) {
                    for m in pins.find_iter(s.as_str()) {
                        let m = m.as_str().trim_end_matches(['.', '-']);
                        bad.push(format!(
                            "{}:{n}: {m}",
                            f.strip_prefix(root).unwrap_or(&f).display()
                        ));
                    }
                }
            }
        }
        assert!(bad.is_empty(), "Resolve version-like literals at runtime or document a fallback in src-tauri/src/pins.rs.\n{}", bad.join("\n"));
    }
}
