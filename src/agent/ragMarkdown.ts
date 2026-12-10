// RAG 마크다운 전처리 순수 로직 (HTML 주석 정리, 탭 구분 표 -> GFM 표 변환, [1] 인용 배지 분리)

export interface TextSegment {
  type: "text" | "cite";
  value: string;
}

/** HTML 주석(예: <!-- 쪽 1 -->)을 제거하되 <개정 2026. 11. 10.> 같은 법령 표기는 그대로 보존한다. 줄 앞 들여쓰기(목록 단계)는 남긴다. */
export function stripHtmlComments(raw: string): string {
  return raw.replace(/<!--[\s\S]*?-->/g, "").replace(/(\S)[ \t]{2,}/g, "$1 ");
}

function escapePipe(cell: string): string {
  return cell.trim().replace(/\|/g, "\\|");
}

function isTsvLine(line: string): boolean {
  const tabCount = (line.match(/\t/g) ?? []).length;
  return tabCount >= 2;
}

/**
 * 연속된 탭 구분(TSV) 표 블록(2줄 이상, 줄당 탭 2개 이상)을 GFM 파이프 표로 변환한다.
 * 코드 펜스(```) 내부는 건드리지 않는다.
 */
export function convertTsvTablesToGfm(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const out: string[] = [];
  let inFence = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(line);
      i++;
      continue;
    }

    if (!inFence && isTsvLine(line)) {
      const block: string[] = [];
      let j = i;
      while (j < lines.length && isTsvLine(lines[j])) {
        block.push(lines[j]);
        j++;
      }

      if (block.length >= 2) {
        const rows = block.map((row) =>
          row.split("\t").map((cell) => escapePipe(stripHtmlComments(cell))),
        );
        const colCount = Math.max(...rows.map((r) => r.length));
        const padRow = (r: string[]) => {
          const padded = [...r];
          while (padded.length < colCount) padded.push("");
          return `| ${padded.join(" | ")} |`;
        };
        if (out.length > 0 && out[out.length - 1].trim() !== "") {
          out.push("");
        }
        out.push(padRow(rows[0]));
        out.push(`| ${Array(colCount).fill("---").join(" | ")} |`);
        for (let r = 1; r < rows.length; r++) {
          out.push(padRow(rows[r]));
        }
        out.push("");
        i = j;
        continue;
      }
    }

    out.push(line);
    i++;
  }

  return out.join("\n");
}

/**
 * `**104곳(사업장 82곳)**이고`처럼 굵은 글씨가 괄호·기호로 끝나고 한글이 바로 붙으면 마크다운 규칙상 굵게로 읽히지 않아 별표가 그대로 보인다.
 * 굵은 글씨 안쪽의 그 자리에 보이지 않는 글자(U+2060)를 넣어 굵게로 읽히게 한다.
 */
export function fixBoldNextToLetters(line: string): string {
  return line
    .split(/(`[^`]*`)/)
    .map((part, i) => i % 2 ? part : part.replace(/\*\*(?!\s)([^*\n]*[^*\s])\*\*/gu, (whole, body: string, at: number, all: string) => {
      const before = /[\p{L}\p{N}]$/u.test(all.slice(0, at)) && /^[\p{P}\p{S}]/u.test(body);
      const after = /^[\p{L}\p{N}]/u.test(all.slice(at + whole.length)) && /[\p{P}\p{S}]$/u.test(body);
      return `**${before ? "\u2060" : ""}${body}${after ? "\u2060" : ""}**`;
    }))
    .join("");
}

/**
 * RAG 응답 마크다운을 렌더링 전에 정리한다.
 * - 코드 블록 밖의 HTML 주석(<!-- 쪽 1 -->) 제거
 * - 탭 구분 원문 인용 표를 GFM 표로 자동 변환
 */
export function preprocessRagMarkdown(raw: string): string {
  if (!raw) return "";
  const lines = raw.split(/\r?\n/);
  let inFence = false;
  const cleaned = lines.map((line) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    // 탭 구분 표는 탭을 유지한 채 주석만 제거
    if (isTsvLine(line)) {
      return line.replace(/<!--[\s\S]*?-->/g, "");
    }
    return fixBoldNextToLetters(stripHtmlComments(line));
  });
  return convertTsvTablesToGfm(cleaned.join("\n"));
}

/**
 * 일반 텍스트에서 `[1]`, `[2]` 형태의 출처 인용 번호를 분리한다.
 */
export function splitInlineCitations(text: string): TextSegment[] {
  const re = /\[(\d{1,3})\]/g;
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, match.index) });
    }
    segments.push({ type: "cite", value: match[1] });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }
  return segments;
}

/** 마크다운 링크 URL이 안전한 프로토콜인지 검증한다. */
export function isSafeHref(href?: string): boolean {
  if (!href) return false;
  const trimmed = href.trim().toLowerCase();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("/")
  );
}
