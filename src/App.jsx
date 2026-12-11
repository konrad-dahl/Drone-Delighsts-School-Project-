// File: src/App.jsx

import { useRoutes } from "react-router-dom";
import { routeObjects } from "./site/routeTable";
import { bootstrapLocalData } from "./utils/bootstrapLocalData";

bootstrapLocalData();

// The router wraps App in main.jsx; the pages and their addresses live in src/site/routeTable.tsx.
function App() {
  return useRoutes(routeObjects);
}

export default App;
