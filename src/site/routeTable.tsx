// The route table: each key of routes.ts maps to a page component, and both languages get a route for it.
import type { ComponentType } from "react";
import type { RouteObject } from "react-router-dom";
import type { Lang } from "../i18n/dictionary";
import CartPage from "../pages/CartPage";
import CheckoutPage from "../pages/CheckoutPage";
import ConfirmationPage from "../pages/ConfirmationPage";
import HomePage from "../pages/HomePage";
import LoginPage from "../pages/auth/LoginPage";
import MenuPage from "../pages/MenuPage";
import PrivacyPage from "../pages/PrivacyPage";
import ProfilePage from "../pages/auth/ProfilePage";
import LangRoot from "./LangRoot";
import NotFoundPage from "./NotFoundPage";
import { routeKeys, routes, type RouteKey } from "./routes";

// A page added to routes.ts needs its component here: the Record type refuses a table that misses a key.
export const pageTable: Record<RouteKey, ComponentType<{ lang: Lang }>> = {
  home: HomePage,
  menu: MenuPage,
  cart: CartPage,
  checkout: CheckoutPage,
  confirmation: ConfirmationPage,
  login: LoginPage,
  profile: ProfilePage,
  privacy: PrivacyPage,
};

export const routeObjects: RouteObject[] = [
  {
    element: <LangRoot />,
    children: [
      ...(["en", "sv"] as const).flatMap((lang) =>
        routeKeys.map((key) => {
          const Page = pageTable[key];
          return { path: routes[lang][key], element: <Page lang={lang} /> };
        }),
      ),
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
