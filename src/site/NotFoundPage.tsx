// The catch-all route's page: English text first and the Swedish text below, because an unknown address has no language.
// The server answers index.html with status 200 for any address, so a missing page carries a 200.
import { Link } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "./routes";

export default function NotFoundPage() {
  const en = dictionary.en.notFound;
  const sv = dictionary.sv.notFound;
  return (
    <div className="page not-found">
      <section>
        <h1 className="page-title">{en.title}</h1>
        <p className="page-lede">{en.body}</p>
        <Link className="btn btn-primary btn-large" to={routes.en.home}>
          {en.cta}
        </Link>
      </section>
      <section lang="sv">
        <h2 className="not-found-title">{sv.title}</h2>
        <p className="page-lede">{sv.body}</p>
        <Link className="btn btn-quiet btn-large" to={routes.sv.home}>
          {sv.cta}
        </Link>
      </section>
    </div>
  );
}
