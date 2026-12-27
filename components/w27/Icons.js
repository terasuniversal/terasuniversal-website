import s from "./w27.module.css";

// Decorative line icons (aria-hidden). Same paths as the C2.1 prototype.
const paths = {
  shield: <><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2" />,
  chat: <><path d="M20 12a8 8 0 01-11.6 7.1L4 20l1-4.2A8 8 0 1120 12z" /><path d="M9 10.5h6M9 13.5h4" /></>,
  mail: <><path d="M3 6h18v12H3z" /><path d="M3 7l9 6 9-6" /></>,
  pin: <><path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></>,
  pause: <path d="M9 5v14M15 5v14" />,
  replay: <><path d="M5 12a7 7 0 107-7H7" /><path d="M10 2L7 5l3 3" /></>,
  play: <path d="M8 5l11 7-11 7z" />,
};

export default function Icon({ name }) {
  return <svg className={s.ico} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}
