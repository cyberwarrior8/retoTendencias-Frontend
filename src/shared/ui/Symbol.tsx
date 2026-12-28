import { useState } from "react";

const paths = {
  menu: "M3 5h18M3 12h18M3 19h18",
  close: "M5 5l14 14M5 19 19 5",
  plus: "M12 4v16M4 12h16",
  refresh: "M4 10a8 8 0 0 1 14-4l2 3m0-6v6h-6M20 14A8 8 0 0 1 6 18l-2-3m0 6v-6h6",
  bank: "M2 9l10-6 10 6H2zm3 3v6m4.7-6v6m4.6-6v6m4.7-6v6M2 21h20",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  shield: "M12 2 3.5 5v6c0 5 3.5 9 8.5 11 5-2 8.5-6 8.5-11V5L12 2Zm-3.5 10 2.4 2.5 4.8-5",
  check: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM7.5 12l3 3 6-6",
  neutral: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8 12h8",
  attention: "M12 3 1.8 21h20.4L12 3Zm0 6v5m0 3.4v.1",
  cross: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9l6 6m0-6-6 6",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  list: "M8 5h12M8 12h12M8 19h12M3 5h.5M3 12h.5M3 19h.5",
  edit: "M19 14v6H4V5h6m8-3 4 4-11 11H7v-4L18 2Z",
  books: "M3 3h5v18H3zm5 0h5v18H8zm6 2 4-1 4 16-4 1z",
  budget: "M3 6h16v14H3zM4 6l13-4v4m4 5h-7v5h7z",
  bell: "M3 17h18l-2-4V9A7 7 0 0 0 5 9v4l-2 4Zm7 3a2.4 2.4 0 0 0 4 0",
  bars: "M3 21V11h4v10zm7 0V3h4v18zm7 0V7h4v14z",
  calendar: "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18",
  cart: "M2 3h3l3 13h11l3-10H6m5 14a1 1 0 1 1-2 0 1 1 0 1 1 2 0Zm8 0a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z",
  folder: "M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v11H2z",
  layers: "m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2",
  exit: "M10 4H3v16h7M8 12h13l-5-5m5 5-5 5",
  light: "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dark: "M21 14a9 9 0 0 1-11-11A9.2 9.2 0 1 0 21 14Z",
  system: "M4 4h16a1 1 0 0 1 1 1v11H3V5a1 1 0 0 1 1-1ZM12 16v4m-4 0h8",
  settings: "M9.8 2h4.4l.6 2.5 1.8 1 2.5-.7 2.2 3.8-1.8 1.9v3l1.8 1.9-2.2 3.8-2.5-.7-1.8 1-.6 2.5H9.8l-.6-2.5-1.8-1-2.5.7-2.2-3.8 1.8-1.9v-3L2.7 8.6l2.2-3.8 2.5.7 1.8-1zM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0Z",
  bookmark: "M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  back: "M20 12H4l6-6m-6 6 6 6",
  swap: "M3 7h18l-5-5m5 15H3l5 5",
};

export function SymbolIcon({ name }: { name: keyof typeof paths }) {
  return <svg className="symbol" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

export function Brand() {
  const [failed, setFailed] = useState(false);
  return <strong className="brand">
    {failed ? <span className="brand-name">PACC</span> : <img alt="PACC" width="44" height="44"
      src="/brand/pacc-09-v2-128.png" srcSet="/brand/pacc-09-v2-256.png 2x"
      onError={() => setFailed(true)} />}
  </strong>;
}
