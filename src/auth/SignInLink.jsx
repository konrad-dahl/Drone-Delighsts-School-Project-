// The signed-out account control: a link to the login page, styled as the kit's button.
import { Link, useLocation } from "react-router-dom";
import { langOf, routes } from "../site/routes";

const SignInLink = (/** @type {{ to: string, label: string }} */ { to, label }) => {
  const { pathname } = useLocation();
  // From the checkout it leads back to the checkout.
  const state = pathname === routes[langOf(pathname)].checkout ? { from: "checkout" } : undefined;
  return (
    <Link to={to} state={state} className="account-button">
      {label}
    </Link>
  );
};

export default SignInLink;
