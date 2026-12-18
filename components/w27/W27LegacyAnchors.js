"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Website 2027 homepage (P2-b): old homepage anchors whose sections are not part of the C2.1 page. The shared
// components/home/LegacyAnchors.js (rendered alongside, unchanged) still handles its own list and the scroll placement;
// this adds only the anchors of the previous homepage that would otherwise land at the top of the page. Anchors that the
// W27 page carries itself (#programmes, #upcoming-training, #courses, #recognition, #about, #industries, #facilities,
// #contact) are never redirected.
const destinations = {
  faq: "/faq",
  newsletter: "/insights",
  delivery: "/corporate-training",
  training: "#programmes",
  services: "/services",
  home: "#top",
};

export default function W27LegacyAnchors() {
  const router = useRouter();
  useEffect(() => {
    const follow = () => {
      let id = "";
      try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
      const target = Object.hasOwn(destinations, id) ? destinations[id] : null;
      if (!target || document.getElementById(id)) return;
      if (target.startsWith("#")) document.getElementById(target.slice(1))?.scrollIntoView();
      else router.replace(target);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [router]);
  return null;
}
