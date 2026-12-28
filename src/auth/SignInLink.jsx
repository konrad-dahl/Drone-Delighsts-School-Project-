// The signed-out account control: a link to the login page, styled as the kit's button.
import { Link } from "react-router-dom";

const SignInLink = (/** @type {{ to: string, label: string }} */ { to, label }) => (
  <Link to={to} className="account-button">
    {label}
  </Link>
);

export default SignInLink;
