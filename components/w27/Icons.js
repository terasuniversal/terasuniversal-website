import s from "./w27.module.css";

// Decorative line icons (aria-hidden). Same paths as the C2.1 prototype.
const paths = {
  shield: <><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2" />,
  chat: <><path d="M20 12a8 8 0 01-11.6 7.1L4 20l1-4.2A8 8 0 1120 12z" /><path d="M9 10.5h6M9 13.5h4" /></>,
  pause: <path d="M9 5v14M15 5v14" />,
  play: <path d="M8 5l11 7-11 7z" />,
};

export default function Icon({ name }) {
  return <svg className={s.ico} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}
