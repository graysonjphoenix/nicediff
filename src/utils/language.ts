import type { Extension } from "@codemirror/state";

export interface DetectedLanguage {
  label: string;
  key: string;
}

export function detectLanguageMeta(
  filename: string | null | undefined
): DetectedLanguage {
  if (!filename) return { label: "Plain Text", key: "plain" };
  const cleaned = filename.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const base = cleaned.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  const ext = base.includes(".") ? base.split(".").pop() ?? "" : "";

  switch (ext) {
    case "ts":
      return { label: "TypeScript", key: "ts" };
    case "tsx":
      return { label: "TypeScript JSX", key: "tsx" };
    case "js":
    case "mjs":
    case "cjs":
      return { label: "JavaScript", key: "js" };
    case "jsx":
      return { label: "JavaScript JSX", key: "jsx" };
    case "rs":
      return { label: "Rust", key: "rs" };
    case "py":
    case "pyi":
      return { label: "Python", key: "py" };
    case "java":
      return { label: "Java", key: "java" };
    case "kt":
    case "kts":
    case "groovy":
    case "gradle":
      return { label: "JVM / Kotlin", key: "java" };
    case "go":
      return { label: "Go", key: "go" };
    case "c":
    case "h":
    case "cc":
    case "cpp":
    case "cxx":
    case "hpp":
    case "hxx":
      return { label: "C / C++", key: "cpp" };
    case "json":
    case "jsonc":
      return { label: "JSON", key: "json" };
    case "html":
    case "htm":
    case "vue":
      return { label: "HTML", key: "html" };
    case "css":
    case "scss":
    case "less":
      return { label: "CSS", key: "css" };
    case "md":
    case "markdown":
      return { label: "Markdown", key: "md" };
    case "yml":
    case "yaml":
      return { label: "YAML", key: "yaml" };
    case "sql":
      return { label: "SQL", key: "sql" };
    case "xml":
    case "svg":
    case "plist":
    case "pom":
      return { label: "XML", key: "xml" };
    default:
      return { label: "Plain Text", key: "plain" };
  }
}

const langCache = new Map<string, Extension | null>();

/**
 * Dynamically imports only the CodeMirror language grammar needed for the
 * active file, keeping startup fast and main bundle lean.
 */
export async function loadLanguageExtension(
  key: string
): Promise<Extension | null> {
  if (langCache.has(key)) {
    return langCache.get(key) ?? null;
  }

  let ext: Extension | null = null;
  switch (key) {
    case "ts": {
      const { javascript } = await import("@codemirror/lang-javascript");
      ext = javascript({ typescript: true });
      break;
    }
    case "tsx": {
      const { javascript } = await import("@codemirror/lang-javascript");
      ext = javascript({ typescript: true, jsx: true });
      break;
    }
    case "js": {
      const { javascript } = await import("@codemirror/lang-javascript");
      ext = javascript();
      break;
    }
    case "jsx": {
      const { javascript } = await import("@codemirror/lang-javascript");
      ext = javascript({ jsx: true });
      break;
    }
    case "rs": {
      const { rust } = await import("@codemirror/lang-rust");
      ext = rust();
      break;
    }
    case "py": {
      const { python } = await import("@codemirror/lang-python");
      ext = python();
      break;
    }
    case "java": {
      const { java } = await import("@codemirror/lang-java");
      ext = java();
      break;
    }
    case "go": {
      const { go } = await import("@codemirror/lang-go");
      ext = go();
      break;
    }
    case "cpp": {
      const { cpp } = await import("@codemirror/lang-cpp");
      ext = cpp();
      break;
    }
    case "json": {
      const { json } = await import("@codemirror/lang-json");
      ext = json();
      break;
    }
    case "html": {
      const { html } = await import("@codemirror/lang-html");
      ext = html();
      break;
    }
    case "css": {
      const { css } = await import("@codemirror/lang-css");
      ext = css();
      break;
    }
    case "md": {
      const { markdown } = await import("@codemirror/lang-markdown");
      ext = markdown();
      break;
    }
    case "yaml": {
      const { yaml } = await import("@codemirror/lang-yaml");
      ext = yaml();
      break;
    }
    case "sql": {
      const { sql } = await import("@codemirror/lang-sql");
      ext = sql();
      break;
    }
    case "xml": {
      const { xml } = await import("@codemirror/lang-xml");
      ext = xml();
      break;
    }
    default:
      ext = null;
  }

  langCache.set(key, ext);
  return ext;
}
