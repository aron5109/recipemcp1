# recipemcp1

MCP-þjónn fyrir mataruppskriftir. Hann leitar í tilbúnu safni og í community recipes sem notendur senda inn, og ber uppskrift saman við það sem er til í búrinu.

| Verkfæri | Hlutverk |
|---|---|
| `search_recipes` | Leitar eftir orðum, flokki, tíma, mataræði og ofnæmisvöldum. |
| `get_recipe` | Sækir uppskrift og reiknar magn fyrir valinn fjölda skammta. |
| `create_shopping_list` | Leggur saman hráefni úr einni eða fleiri uppskriftum. |
| `compare_with_pantry` | Segir hvað er til og hvað vantar, til dæmis „vantar 2 egg“. |
| `submit_community_recipe` | Vistar uppskrift í community recipes. |

Óþekktur ofnæmisvaldur telst aldrei öruggur og uppskrift án tíma kemur ekki upp í tímaleit. Innsendar uppskriftir eru óyfirfarnar og fá því engar ofnæmismerkingar.

## Tenging við pantry MCP

MCP-þjónar tala ekki beint hver við annan. Gervigreindin sem notar báða les búrið úr pantry-þjóninum og sendir það í `compare_with_pantry`, svo hvaða pantry MCP sem er gengur. Án pantry MCP má segja henni hvað er til.

## Uppsetning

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

Community recipes vistast í SQLite-skrá, sjálfgefið `data/community.local.db`. Þjónninn keyrir á einni tölvu, svo þeir sem nota sömu skrá deila uppskriftunum. Til að allir geti sent inn þarf að hýsa þjóninn; það er ekki komið.

**Þessi geymsla er opin öllum.** Ekki setja eigin uppskriftasöfn eða lykla í hana. Skrár sem enda á `.local.json` eða `.db` eru utan Git.
