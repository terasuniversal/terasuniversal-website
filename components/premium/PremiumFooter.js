import FrameFooter from "../w27/frame/FrameFooter";
import W27Footer from "../w27/W27Footer";
import W27FooterMs from "../w27/W27FooterMs";
import { w27Body } from "../w27/fonts";
import s from "../w27/w27.module.css";

// GO D-1 (Owner decision KV-4): the Website 2027 footer on every page that uses this shared footer, including the five links the
// earlier menu and footer had and the W27 footer did not (Services, News & articles, Stories, Gallery, Search). The earlier
// footer is the version of this file at fc001756 (scripts/w27-d1-approved.mts).
export default function PremiumFooter() {
  return (
    <div className={`${s.w27} ${s.frameBottom} ${w27Body.variable}`}>
      <FrameFooter en={<W27Footer />} ms={<W27FooterMs />} />
    </div>
  );
}
