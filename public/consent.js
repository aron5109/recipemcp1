const byId = (id) => document.getElementById(id);
const say = (message) => (byId("status").textContent = message);
const show = (id) => ["sign-in", "consent"].forEach((section) => (byId(section).hidden = section !== id));

const { url, key } = window.recipeConfig;
const { auth } = window.supabase.createClient(url, key, { auth: { flowType: "pkce" } });
const authorizationId = new URLSearchParams(location.search).get("authorization_id");
const returnTo = `${location.origin}/oauth/consent?authorization_id=${encodeURIComponent(authorizationId ?? "")}`;

/** Runs one request at a time and shows a failure in place of leaving the page silent. */
async function run(message, failure, action) {
  const buttons = document.querySelectorAll("button");
  buttons.forEach((button) => (button.disabled = true));
  say(message);
  try {
    const { data, error } = await action();
    if (error) throw error;
    return data;
  } catch (error) {
    console.error(error);
    say(failure);
  } finally {
    buttons.forEach((button) => (button.disabled = false));
  }
}

const expired = "Tengingin er útrunnin eða ógild. Byrjaðu aftur í forritinu sem þú varst að tengja.";

async function decide(method) {
  const data = await run("Augnablik…", expired, () => auth.oauth[method](authorizationId, { skipBrowserRedirect: true }));
  if (data) location.assign(data.redirect_url);
}

async function start() {
  if (!authorizationId) return say("Opnaðu þessa síðu úr forritinu sem þú vilt tengja við uppskriftirnar.");
  const { data } = await auth.getSession();
  if (!data.session) {
    say("");
    return show("sign-in");
  }
  const details = await run("Augnablik…", expired, () => auth.oauth.getAuthorizationDetails(authorizationId));
  if (!details) return;
  if (!details.authorization_id) return location.assign(details.redirect_url);
  byId("client").textContent = details.client.name || "Óþekkt forrit";
  byId("user").textContent = details.user.email;
  byId("destination").textContent = new URL(details.redirect_uri).host || details.redirect_uri;
  say("");
  show("consent");
}

byId("google").addEventListener("click", () =>
  run("Opna Google…", "Innskráning með Google tókst ekki.", () =>
    auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnTo } }),
  ),
);
byId("email-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const sent = await run("Sendi hlekk…", "Ekki tókst að senda hlekkinn. Reyndu aftur eftir smástund.", () =>
    auth.signInWithOtp({ email: byId("email").value, options: { emailRedirectTo: returnTo } }),
  );
  if (sent) say("Hlekkur er á leiðinni. Opnaðu hann í þessum sama vafra.");
});
byId("approve").addEventListener("click", () => decide("approveAuthorization"));
byId("deny").addEventListener("click", () => decide("denyAuthorization"));

start().catch((error) => {
  console.error(error);
  say("Eitthvað fór úrskeiðis. Reyndu að endurhlaða síðuna.");
});
