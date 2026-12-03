// `react-markdown` (v9) and `remark-gfm` (v4) ship their own types. These
// minimal declarations only apply where the packages are not installed and
// types fail to resolve; real installed types take priority wherever they
// resolve.
declare module 'react-markdown' {
  import { ReactElement, ReactNode } from 'react';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Components = Record<string, (props: any) => ReactNode>;

  export type Options = {
    children?: string;
    className?: string;
    remarkPlugins?: unknown[];
    components?: Components;
  };

  export default function ReactMarkdown(props: Options): ReactElement;
}

declare module 'remark-gfm' {
  const remarkGfm: unknown;
  export default remarkGfm;
}
