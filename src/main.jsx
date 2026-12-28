// File: src/main.jsx

import "@fontsource-variable/schibsted-grotesk";
import "@konrad-dahl/clerk-kit/account.css";
import "./styles/index.scss";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

createRoot(root).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>
);
