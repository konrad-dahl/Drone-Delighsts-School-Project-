// File: src/main.jsx

import "@fontsource-variable/schibsted-grotesk";
import "@konrad-dahl/clerk-kit/account.css";
import "./styles/index.scss";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>
);
