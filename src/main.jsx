// File: src/main.jsx

import "@fontsource-variable/schibsted-grotesk";
import "./styles/index.scss";
import "./i18n.js";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(<App />);
