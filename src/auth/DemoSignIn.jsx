// The demo sign-in: a list of invented people. It shows only in a demo build.
import { useAppAuth } from "@konrad-dahl/clerk-kit/react";
import { dictionary } from "../i18n/dictionary";
import { demoPeople, setDemoUser } from "./demo";

const DemoSignIn = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang].auth;
  const { refresh } = useAppAuth();

  const choose = async (/** @type {string} */ email) => {
    setDemoUser(email);
    await refresh();
  };

  return (
    <div className="demo-signin">
      <h2>{t.demoTitle}</h2>
      <p className="muted">{t.demoLede}</p>
      <ul>
        {demoPeople.map((person) => (
          <li key={person.email}>
            <button type="button" className="btn btn-quiet" onClick={() => choose(person.email)}>
              {t.demoContinueAs(person.name)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default DemoSignIn;
