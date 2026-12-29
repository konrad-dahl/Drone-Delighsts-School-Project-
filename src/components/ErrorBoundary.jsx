// What stands in place of a page that throws while it is drawn, where there would otherwise be a blank window. The
// header and the footer stay, and another address gets a new try.

import { Component } from "react";
import { Link } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";

/** @typedef {{ lang: import("../i18n/dictionary").Lang, path: string, children: import("react").ReactNode }} Props */
/** @typedef {{ failed: boolean, path: string }} State */

/** @extends {Component<Props, State>} */
class ErrorBoundary extends Component {
  constructor(/** @type {Props} */ props) {
    super(props);
    this.state = { failed: false, path: props.path };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  // Not a `key` on the boundary: that would draw every page anew on a change of language and lose what is typed.
  static getDerivedStateFromProps(/** @type {Props} */ props, /** @type {State} */ state) {
    return props.path === state.path ? null : { failed: false, path: props.path };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { lang } = this.props;
    const t = dictionary[lang];
    return (
      <div className="page">
        <h1 className="page-title">{t.errorPage.title}</h1>
        <p className="page-lede" role="alert">
          {t.errorPage.body}
        </p>
        <div className="page-actions">
          <button type="button" className="btn btn-primary btn-large" onClick={() => window.location.reload()}>
            {t.errorPage.reload}
          </button>
          <Link className="btn btn-quiet btn-large" to={routes[lang].home}>
            {t.confirmation.goHome}
          </Link>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
