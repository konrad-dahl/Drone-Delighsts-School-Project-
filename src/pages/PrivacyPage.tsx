// The privacy page at /integritet and /en/privacy. The text is in site/privacy.ts; this file only sets it and turns the
// addresses in it into links. While payment happens on Stripe's page, a section about that is part of the text.
import { useEffect, useState } from "react";
import { apiAnswers } from "../api/orderService";
import { privacy, stripeSection } from "../site/privacy";
import type { Lang } from "../i18n/dictionary";

const LINKS: Record<string, string> = {
  "contact@konradsystems.se": "mailto:contact@konradsystems.se",
  "imy.se": "https://www.imy.se/",
  "clerk.com/legal/dpa": "https://clerk.com/legal/dpa",
  "stripe.com/privacy": "https://stripe.com/privacy",
  "cloudflare.com/cloudflare-customer-dpa": "https://www.cloudflare.com/cloudflare-customer-dpa/",
};

// The capture group keeps each address as a piece of its own when a paragraph is split.
const ADDRESS = new RegExp(`(${Object.keys(LINKS).map((a) => a.replaceAll(".", "\\.")).join("|")})`);

const linked = (text: string) =>
  text.split(ADDRESS).map((piece, i) =>
    Object.hasOwn(LINKS, piece) ? (
      <a key={i} href={LINKS[piece]}>
        {piece}
      </a>
    ) : (
      piece
    ),
  );

const PrivacyPage = ({ lang }: { lang: Lang }) => {
  const page = privacy[lang];
  const [stripe, setStripe] = useState(false);

  useEffect(() => {
    let live = true;
    apiAnswers().then((answers) => live && setStripe(answers?.stripe ?? false));
    return () => {
      live = false;
    };
  }, []);

  // The fourth section is the one about saving details and ordering.
  const sections = stripe ? [...page.sections.slice(0, 4), stripeSection[lang], ...page.sections.slice(4)] : page.sections;

  return (
    <div className="page privacy">
      <h1 className="page-title">{page.title}</h1>
      <p className="page-lede">{page.lede}</p>
      <p className="privacy-updated">{page.updated}</p>
      {sections.map((section) => (
        <section key={section.h}>
          <h2>{section.h}</h2>
          {section.p.map((p) => (
            <p key={p}>{linked(p)}</p>
          ))}
        </section>
      ))}
    </div>
  );
};

export default PrivacyPage;
