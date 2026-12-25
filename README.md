# recipemcp1

MCP-þjónn fyrir mataruppskriftir. Hann leitar í tilbúnu safni og í community recipes sem notendur senda inn, og ber uppskrift saman við það sem er til í búrinu.

| Verkfæri | Hlutverk |
|---|---|
| `search_recipes` | Leitar eftir orðum, flokki, tíma, mataræði og ofnæmisvöldum. |
| `get_recipe` | Sækir uppskrift og reiknar magn fyrir valinn fjölda skammta. |
| `create_shopping_list` | Leggur saman hráefni úr einni eða fleiri uppskriftum. |
| `compare_with_pantry` | Segir hvað er til og hvað vantar, til dæmis „vantar 2 egg“. |
| `submit_community_recipe` | Vistar uppskrift í community recipes. |
| `delete_community_recipe` | Eyðir uppskrift sem notandinn sendi sjálfur inn. |

Óþekktur ofnæmisvaldur telst aldrei öruggur og uppskrift án tíma kemur ekki upp í tímaleit. Innsendar uppskriftir eru óyfirfarnar og fá því engar ofnæmismerkingar.

## Tenging við pantry MCP

MCP-þjónar tala ekki beint hver við annan. Gervigreindin sem notar báða les búrið úr pantry-þjóninum og sendir það í `compare_with_pantry`, svo hvaða pantry MCP sem er gengur. Án pantry MCP má segja henni hvað er til.

## Keyra á eigin tölvu

Þarf Node.js 22.18 eða nýrra.

```
npm ci
npm test
```

Stilling fyrir MCP-biðlara, til dæmis Claude Desktop:

```json
{
  "mcpServers": {
    "uppskriftir": {
      "command": "node",
      "args": ["/slóð/að/recipemcp1/src/index.ts"],
      "env": { "RECIPES_FILE": "/slóð/að/recipes.json", "COMMUNITY_DB": "/slóð/að/community.db" }
    }
  }
}
```

Án `RECIPES_FILE` notar þjónninn tvær tilbúnar sýniuppskriftir úr [data/example-recipes.json](data/example-recipes.json). Sú skrá sýnir líka sniðið; [src/catalogue.ts](src/catalogue.ts) skilgreinir alla reiti.

Community recipes vistast þá í SQLite-skrá, sjálfgefið `data/community.local.db`, og eru aðeins á þeirri tölvu.

## Hýsa fyrir alla á Vercel og Supabase

Allir sem skrá sig inn geta leitað og sent inn uppskriftir. Notaðu sérstakt Supabase-verkefni, því aðgangslyklar notenda gilda í öllu verkefninu.

**Supabase**

1. Keyrðu [supabase/migrations/202612250001_recipes.sql](supabase/migrations/202612250001_recipes.sql) í SQL Editor.
2. Veldu ósamhverfan undirskriftarlykil (ES256) undir JWT Signing Keys. Þjónninn hafnar eldri HS256-lyklum.
3. Kveiktu á OAuth-þjóninum undir Authentication → OAuth Server, settu slóðina `/oauth/consent` og leyfðu dynamic client registration.
4. Settu slóð Vercel-verkefnisins sem Site URL undir URL Configuration og bættu `https://<slóð>/oauth/consent**` við Redirect URLs.
5. Kveiktu á Google undir Sign In / Providers. Innskráning með tölvupósti virkar líka, en innbyggð póstsending Supabase ræður aðeins við fá bréf á klukkustund.

**Vercel**

Tengdu geymsluna við nýtt verkefni og settu `SUPABASE_URL` og `SUPABASE_PUBLISHABLE_KEY` sem umhverfisbreytur. Settu líka `PUBLIC_URL` ef þú notar eigið lén.

**Safnið**

Keyrðu þetta á eigin tölvu. Leynilykillinn fer hvorki í Git né Vercel. Skipunin skiptir öllu hýsta safninu út fyrir skrána.

```
RECIPES_FILE=… SUPABASE_URL=… SUPABASE_SECRET_KEY=… npm run import:catalogue
```

Slóðin sem notendur tengja við gervigreindina er `https://<slóð>/mcp`.

**Rekstur**

- Hver notandi getur sent inn 20 uppskriftir á sólarhring.
- Settu `hidden` á `true` í töflunni `community_recipes` til að taka uppskrift úr birtingu.
- Breytingar á safninu sjást innan fimm mínútna.

**Þessi geymsla er opin öllum.** Ekki setja eigin uppskriftasöfn eða lykla í hana. Skrár sem enda á `.local.json` eða `.db` eru utan Git.
