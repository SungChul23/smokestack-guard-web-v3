// 에이전트 RAG 마크다운 렌더러 (react-markdown + remark-gfm 기반, XSS 안전)
import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { isSafeHref, preprocessRagMarkdown, splitInlineCitations } from "./ragMarkdown";
import styles from "./AgentMarkdown.module.css";

function decorateCitations(node: ReactNode): ReactNode {
  return Children.map(node, (child, idx) => {
    if (typeof child === "string") {
      if (!/\[\d{1,3}\]/.test(child)) return child;
      return splitInlineCitations(child).map((seg, sIdx) =>
        seg.type === "cite" ? (
          <sup key={`${idx}-${sIdx}`} className={styles.citeBadge} title={`근거 [${seg.value}]`}>
            {seg.value}
          </sup>
        ) : (
          seg.value
        ),
      );
    }
    if (isValidElement<{ children?: ReactNode }>(child) && child.props?.children !== undefined) {
      // 코드 블록/인라인 코드 안의 [1]은 배열 인덱스로 유지한다
      if (child.type === "code" || child.type === "pre") return child;
      return cloneElement(child, undefined, decorateCitations(child.props.children));
    }
    return child;
  });
}

const COMPONENTS: Components = {
  p: ({ children }) => <p>{decorateCitations(children)}</p>,
  li: ({ children }) => <li>{decorateCitations(children)}</li>,
  blockquote: ({ children }) => <blockquote>{decorateCitations(children)}</blockquote>,
  table: ({ children }) => (
    <div className={styles.tableWrap}>
      <table className={styles.table}>{children}</table>
    </div>
  ),
  th: ({ children }) => <th>{decorateCitations(children)}</th>,
  td: ({ children }) => <td>{decorateCitations(children)}</td>,
  a: ({ href, children }) =>
    isSafeHref(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

// 물결표 하나는 범위(06:00~07:30)로 쓴다: 취소선은 ~~두 개~~일 때만
const REMARK: Options["remarkPlugins"] = [[remarkGfm, { singleTilde: false }]];

interface AgentMarkdownProps {
  content: string;
}

export default function AgentMarkdown({ content }: AgentMarkdownProps) {
  const prepared = preprocessRagMarkdown(content);
  return (
    <div className={styles.md}>
      <ReactMarkdown remarkPlugins={REMARK} components={COMPONENTS}>
        {prepared}
      </ReactMarkdown>
    </div>
  );
}
