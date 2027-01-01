// The privacy page at /integritet and /en/privacy. It describes what the site does; change it whenever that changes.
// It is true only together with `access_log off;` in Dockerfile.deploy.
import type { Lang } from "../i18n/dictionary";

export type Section = { h: string; p: string[] };
export type PrivacyPage = { title: string; lede: string; updated: string; sections: Section[] };

// Shown only while payment happens on Stripe's page, after the section about ordering.
export const stripeSection: Record<Lang, Section> = {
  sv: {
    h: "Betalningen hos Stripe",
    p: [
      "Du betalar på en sida hos betalningsföretaget Stripe, i testläge: inga riktiga pengar dras. Vi skickar rätterna, antal och priser, en kod för beställningen och sidans språk till Stripe, inte ditt namn eller din adress. Det du själv skriver på Stripes sida, till exempel e-postadress och kort- eller Swishuppgifter, går till Stripe och inte till oss, och Stripe får då också din IP-adress och uppgifter om din webbläsare.",
      "Vi sparar Stripes beteckningar för betalningen och en eventuell återbetalning, och för de meddelanden Stripe skickar oss, så att inget hanteras två gånger. Stripe kan behandla uppgifter utanför EU, bland annat i USA. Läs mer på stripe.com/privacy.",
    ],
  },
  en: {
    h: "Payment through Stripe",
    p: [
      "You pay on a page of the payment company Stripe, in test mode: no real money is taken. We send Stripe the dishes, quantities and prices, a code for the order and the language of the page, not your name or address. What you type on Stripe's page yourself, such as an email address and card or Swish details, goes to Stripe and not to us, and Stripe then also receives your IP address and details about your browser.",
      "We keep Stripe's references for the payment and for any refund, and for the messages Stripe sends us, so that none is handled twice. Stripe may process data outside the EU, including in the United States. Read more at stripe.com/privacy.",
    ],
  },
};

export const privacy: Record<Lang, PrivacyPage> = {
  sv: {
    title: "Integritet",
    lede: "Vad Drone Delights sparar om dig, varför och vilka andra som får det. Drone Delights är ett konceptprojekt: betalningen är ett test utan riktiga pengar och ingenting levereras, men det du skriver in sparas på riktigt.",
    updated: "Uppdaterad 1 januari 2027.",
    sections: [
      {
        h: "Vem som ansvarar",
        p: ["Konrad Dahl, Helsingborg, driver Drone Delights och ansvarar för personuppgifterna. Frågor och önskemål skickas till contact@konradsystems.se."],
      },
      {
        h: "Utan att logga in",
        p: ["Du kan läsa menyn, fylla kundvagnen och öppna kassan utan konto. För att beställa måste du logga in och ange namn, adress och telefonnummer, annars går det inte att beställa. Eftersom ingenting levereras får du gärna hitta på dem."],
      },
      {
        h: "Inloggningen",
        p: [
          "Inloggningen sköts av Clerk, ett företag i USA. Clerk hanterar din e-postadress, ditt lösenord och, om du anger det, ditt namn. Drone Delights får aldrig ditt lösenord. Väljer du att logga in med Google får Clerk ditt namn, din e-postadress och din profilbild från Google.",
          "Du har samma inloggning i TheCord, Volonto och Dial-In, så är du inloggad där är du inloggad även här. Att bara logga in sparar ingenting i Drone Delights databas. Det sker först när du sparar dina uppgifter eller beställer.",
          "Clerk laddas bara på inloggningssidan och, när du är inloggad, på övriga sidor. Då får Clerk din IP-adress och uppgifter om din webbläsare, vilket behövs för att logga in dig (artikel 6.1 b i GDPR).",
        ],
      },
      {
        h: "När du sparar uppgifter eller beställer",
        p: [
          "Då sparar vi ditt namn och din e-postadress från inloggningen, ditt konto-id hos Clerk, när posten skapades och dina leveransuppgifter: namn, telefonnummer, gatuadress, eventuell lägenhet eller våning, postnummer och ort.",
          "För varje beställning sparar vi ett ordernummer, tidpunkten, leveransuppgifterna, din anteckning, rätterna med priser och summa, hur du valde att betala, vilka steg beställningen har gått igenom och när, varje betalning (belopp, betalsätt, om den gick igenom eller betalades tillbaka och vad som hanterade den) och koden som hindrar att samma beställning läggs två gånger. Kortuppgifterna lämnar du till Stripe, och de når aldrig oss. En beställning från tiden innan Stripe tog hand om betalningen kan ha kvar de sista fyra siffrorna i ett kort eller ett Swishnummer.",
          "Namn, e-postadress, adress, telefonnummer och din anteckning sparas krypterade i databasen.",
          "Vi behöver uppgifterna för att ge dig det du ber om: kontot, beställningen och din orderhistorik (artikel 6.1 b).",
        ],
      },
      {
        h: "I din webbläsare",
        p: [
          "Webbläsaren sparar ditt val av ljust eller mörkt tema, din kundvagn, dina favoriträtter och en kod som hindrar att samma beställning läggs två gånger. Tema och favoriter skickas aldrig till oss. Kundvagnen och koden skickas först när du beställer.",
          "Skriver du något i kassan innan du loggar in sparas det i den fliken medan du loggar in: namn, telefonnummer, adress, din anteckning och, om kassan frågar efter det, kortets sista fyra siffror eller Swishnumret. Det tas bort när du är tillbaka i kassan, eller när du stänger fliken, och skickas till oss först när du beställer.",
          "Clerk, och Cloudflare som står framför Clerk, sätter kakor och sparar poster i webbläsaren bara när du öppnar inloggningssidan eller är inloggad. Kakor vars namn börjar med __client håller reda på inloggningen i upp till 400 dagar, också mellan våra fyra sajter, och __session bär den medan du är inloggad. Kakorna __cf_bm (30 minuter) och _cfuvid (tills du stänger webbläsaren) skyddar inloggningen mot robotar, och poster vars namn börjar med __clerk hör till inloggningen och dess skydd mot missbruk. Det finns inga kakor för reklam eller besöksstatistik.",
        ],
      },
      {
        h: "Webbservern",
        p: [
          "Sajten körs på en server hos Hetzner i Tyskland. Av säkerhetsskäl skriver webbservern en rad per anrop i en logg: din IP-adress, metoden, värdnamnet, sökvägen utan något efter ett frågetecken, versionen av webbprotokollet, statuskoden, storleken på förfrågan och på svaret, hur lång tid det tog och när anropet kom. Raden innehåller inga kakor, rubriker eller innehåll.",
          "Loggen finns för att hitta och spåra intrång och hålla sajten igång, vilket är vårt berättigade intresse (artikel 6.1 f). Den kan bara läsas av serverns administratörer och raderas efter 14 dagar. Den dagliga kopian av hela servern, som sparas i en vecka, kan hålla kvar en rad upp till en vecka längre.",
          "För att ingen ska kunna överbelasta sajten räknar den också anropen per IP-adress och, när du är inloggad, per konto. Räkningen finns bara i minnet, i ungefär en minut (artikel 6.1 f).",
        ],
      },
      {
        h: "När du mejlar oss",
        p: ["Mejl till contact@konradsystems.se går via Cloudflare och hamnar i Konrads inkorg hos Google. Vi använder dem för att svara dig (artikel 6.1 f, eller 6.1 c när du använder dina rättigheter) och raderar dem två år efter vår senaste kontakt, eller tidigare om du ber om det."],
      },
      {
        h: "Utanför EU",
        p: ["Clerk, Cloudflare och Google är amerikanska företag, så en del uppgifter kan behandlas i USA. Överföringarna bygger på EU–US Data Privacy Framework och, för Clerk och Cloudflare, även på EU:s standardavtalsklausuler i deras biträdesavtal (clerk.com/legal/dpa och cloudflare.com/cloudflare-customer-dpa)."],
      },
      {
        h: "Hur länge, och hur du raderar",
        p: [
          "Beställningar raderas efter 12 månader, och tidigare om du raderar dem eller ber oss göra det. Din kontopost med dina uppgifter raderas när den är mer än 12 månader gammal och saknar beställningar, och tidigare om du raderar den eller ber oss göra det. På kontosidan kan du radera det Drone Delights har sparat, och även din gemensamma inloggning om du vill.",
          "Att radera här tar inte bort det TheCord, Volonto eller Dial-In har sparat om dig. Raderar du i stället kontot i kontomenyn försvinner bara inloggningen, medan det sajterna har sparat finns kvar. Radera därför uppgifterna på varje sajt först, eller skriv till contact@konradsystems.se.",
          "Servern säkerhetskopieras varje natt, så det du har raderat kan finnas kvar i en säkerhetskopia i upp till 14 dagar.",
        ],
      },
      {
        h: "Dina rättigheter",
        p: [
          "Du kan begära att få veta vad som finns sparat om dig, få det rättat eller raderat, begränsa användningen och få en kopia att ta med dig. Dina leveransuppgifter ändrar du själv på kontosidan, och där kan du också ladda ner dina uppgifter och beställningar.",
          "Du kan invända mot det vi gör med stöd av vårt berättigade intresse: serverloggen och hur vi hanterar ditt mejl.",
          "Skriv till contact@konradsystems.se så får du svar inom en månad. Du kan också klaga hos Integritetsskyddsmyndigheten (IMY), imy.se.",
        ],
      },
    ],
  },
  en: {
    title: "Privacy",
    lede: "What Drone Delights keeps about you, why, and who else gets it. Drone Delights is a concept project: payments are tests with no real money and nothing is delivered, but what you type in is really saved.",
    updated: "Updated 1 January 2027.",
    sections: [
      {
        h: "Who is responsible",
        p: ["Konrad Dahl, Helsingborg, Sweden, runs Drone Delights and is responsible for the personal data. Questions and requests go to contact@konradsystems.se."],
      },
      {
        h: "Without signing in",
        p: ["You can read the menu, fill the cart and open the checkout without an account. To order, you must sign in and give a name, an address and a phone number; without them no order can be placed. Since nothing is delivered, you are welcome to make them up."],
      },
      {
        h: "Signing in",
        p: [
          "Sign-in is handled by Clerk, a company in the United States. Clerk handles your email address, your password and, if you give it, your name. Drone Delights never receives your password. If you choose to sign in with Google, Google gives Clerk your name, email address and profile picture.",
          "You have the same sign-in on TheCord, Volonto and Dial-In, so if you are signed in there you are signed in here too. Signing in alone saves nothing in the Drone Delights database. That happens only when you save your details or place an order.",
          "Clerk is loaded only on the sign-in page and, while you are signed in, on the other pages. It then receives your IP address and details about your browser, which is needed to sign you in (GDPR art. 6(1)(b)).",
        ],
      },
      {
        h: "When you save your details or order",
        p: [
          "We then save your name and email address from the sign-in, your Clerk account id, when the record was made and your delivery details: name, phone number, street address, apartment or floor if any, postal code and city.",
          "For each order we save an order number, the time, the delivery details, your note, the dishes with prices and total, how you chose to pay, the steps the order has been through and when, each payment (the amount, the method, whether it went through or was refunded, and what handled it) and the code that stops the same order being placed twice. You give your card details to Stripe, and they never reach us. An order from before Stripe took over the payments can still hold the last four digits of a card or a Swish number.",
          "Your name, email address, address, phone number and note are stored encrypted in the database.",
          "We need this to give you what you ask for: the account, the order and your order history (art. 6(1)(b)).",
        ],
      },
      {
        h: "In your browser",
        p: [
          "Your browser keeps your choice of light or dark theme, your cart, your favourite dishes and a code that stops the same order being placed twice. The theme and favourites are never sent to us. The cart and the code are sent only when you order.",
          "If you type something in the checkout before you sign in, that tab keeps it while you do: your name, phone number, address, note and, if the checkout asks for it, the last four digits of the card or the Swish number. It is removed when you are back in the checkout, or when you close the tab, and is sent to us only when you order.",
          "Clerk, and Cloudflare, which sits in front of Clerk, set cookies and store entries in your browser only when you open the sign-in page or are signed in. Cookies whose names start with __client keep track of the sign-in for up to 400 days, across our four sites too, and __session carries it while you are signed in. The cookies __cf_bm (30 minutes) and _cfuvid (until you close the browser) protect the sign-in against bots, and entries whose names start with __clerk belong to the sign-in and its protection against abuse. There are no advertising or visit-statistics cookies.",
        ],
      },
      {
        h: "The web server",
        p: [
          "The site runs on a server at Hetzner in Germany. For security, the web server writes one line per request to a log: your IP address, the method, the host, the path without anything after a question mark, the version of the web protocol, the status, the sizes of the request and the answer, the time it took and the time of the request. The line holds no cookies, headers or content.",
          "The log exists to find and trace intrusions and to keep the site running, which is our legitimate interest (art. 6(1)(f)). Only the server's administrators can read it, and it is deleted after 14 days. The daily copy of the whole server, which is kept for a week, can hold a line for up to a week longer.",
          "So that nobody can overload the site, it also counts requests per IP address and, while you are signed in, per account. The count is held in memory only, for about a minute (art. 6(1)(f)).",
        ],
      },
      {
        h: "When you email us",
        p: ["Email to contact@konradsystems.se passes through Cloudflare and arrives in Konrad's inbox at Google. We use it to answer you (art. 6(1)(f), or art. 6(1)(c) when you use your rights) and delete it two years after our last contact, or sooner if you ask."],
      },
      {
        h: "Outside the EU",
        p: ["Clerk, Cloudflare and Google are US companies, so some data may be processed in the United States. The transfers rest on the EU-US Data Privacy Framework and, for Clerk and Cloudflare, also on the EU standard contractual clauses in their data processing agreements (clerk.com/legal/dpa and cloudflare.com/cloudflare-customer-dpa)."],
      },
      {
        h: "How long, and how to delete",
        p: [
          "Orders are deleted after 12 months, and sooner if you delete them or ask us to. Your account record with your details is deleted once it is more than 12 months old and has no order left, and sooner if you delete it or ask us to. On the account page you can delete what Drone Delights has saved, and your shared sign-in too if you wish.",
          "Deleting here does not remove what TheCord, Volonto or Dial-In have saved about you. If instead you delete the account from the account menu, only the sign-in goes and what the sites have saved stays. So delete the data on each site first, or write to contact@konradsystems.se.",
          "The server is backed up every night, so something you have deleted can stay in a backup for up to 14 days.",
        ],
      },
      {
        h: "Your rights",
        p: [
          "You can ask what is stored about you, have it corrected or deleted, limit its use and get a copy to take elsewhere. You change your delivery details yourself on the account page, where you can also download your data and orders.",
          "You can object to what we do on the ground of our legitimate interest: the server log and how we handle your email.",
          "Write to contact@konradsystems.se and you get an answer within a month. You can also complain to the Swedish Authority for Privacy Protection (IMY), imy.se.",
        ],
      },
    ],
  },
};
