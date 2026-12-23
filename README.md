# kolej-mcp

Serwer MCP do polskich pociągów i klient API w TypeScript, na którym stoi. Bez przeglądarki. Tylko odczyt: niczego nie kupuje, nie wymienia ani nie zwraca.

| Narzędzie            | Co robi                                                        | Wymaga                         |
| -------------------- | -------------------------------------------------------------- | ------------------------------ |
| `search_connections` | połączenia i ceny, z `check_seats` także liczba wolnych miejsc | –, z `check_seats` konto Koleo |
| `station_board`      | odjazdy i przyjazdy                                            | –                              |
| `train_stops`        | postoje pociągu                                                | –                              |
| `free_seats`         | wolne miejsca na całym odcinku (PKP Intercity)                 | konto Koleo                    |
| `seat_plan`          | jak przejechać na siedząco z przesiadką z miejsca na miejsce   | konto Koleo                    |
| `my_tickets`         | Twoje bilety                                                   | konto Koleo                    |
| `disruptions`        | utrudnienia na sieci                                           | klucz PLK                      |

## Podpięcie do Claude Code

```sh
git clone https://github.com/Rei-x/kolej-mcp && cd kolej-mcp && bun install
cp .env.example .env
claude mcp add kolej --scope user -- bun --env-file="$PWD/.env" "$PWD/src/stdio.ts"
```

Wpisz dane konta do `.env`. Konto założone przez Google nie zadziała, potrzebne jest hasło.

## Claude Desktop

W `claude_desktop_config.json`, z pełnymi ścieżkami:

```json
{
  "mcpServers": {
    "kolej": {
      "command": "bun",
      "args": [
        "--env-file=/sciezka/kolej-mcp/.env",
        "/sciezka/kolej-mcp/src/stdio.ts"
      ]
    }
  }
}
```

## Serwer HTTP

`docker compose up` wystawia `/mcp`. Są dwa sposoby dostępu, można włączyć oba:

- **Logowanie kontem Koleo (OAuth):** ustaw `PUBLIC_URL` i `OAUTH_SECRET`. Capy, Claude, ChatGPT i Claude Code otworzą stronę logowania, a każdy zobaczy tylko swoje bilety. Hasło trafia do Koleo i nie jest zapisywane. Sesja jest zaszyfrowana w tokenie klienta, więc serwer nie potrzebuje bazy.
- **Stały token:** `Authorization: Bearer <MCP_AUTH_TOKEN>`. Kto go zna, widzi bilety z konta `KOLEO_EMAIL`; bez tego konta nie ma narzędzi do miejsc i biletów.

Konto założone przez Google potrzebuje hasła, które ustawia się na <https://koleo.pl/password/send>. Po 10 nieudanych próbach z jednego adresu lub na jedno konto logowanie jest zablokowane na 10 minut.

Odłączenie konta: usuń połączenie w aplikacji. Aplikacja, która obsługuje `/revoke`, unieważni też sesję w Koleo. Zmiana `OAUTH_SECRET` wylogowuje wszystkich naraz.

Własną aplikację, np. bramkę MCP, dopuszcza zmienna `OAUTH_CLIENTS`: JSON z dokładnym adresem powrotu i nazwą na stronie logowania, np. `{"https://app.example/callback":"Moja bramka"}`. Wpisz tylko adresy, którym ufasz, bo dostają dostęp do konta Koleo.

## Własna wersja

Kolor stron zmienia `UI_HUE`, a nazwę na stronach błędów i nieznanych adresów `SERVER_NAME`. Wygląd jest w `src/kit`, kopii tego samego katalogu z [mcp-template](https://github.com/Rei-x/mcp-template). Workflow `Sync kit` otwiera PR, gdy coś się tam zmieni. Jeśli chcesz rozwijać wygląd po swojemu, usuń `.github/workflows/sync-kit.yml`.

## Utrudnienia

`disruptions` pojawia się na liście narzędzi dopiero po ustawieniu `PLK_API_KEY`. Klucz jest bezpłatny: wniosek składa się na <https://pdp-api.plk-sa.pl>, trzeba potwierdzić e-mail, a PKP PLK aktywuje klucz w 3-5 dni roboczych. Pakiet Basic daje 100 zapytań na godzinę i 1000 na dobę, a serwer pamięta odpowiedź przez 5 minut. Regulamin wymaga podania źródła danych i zabrania udostępniania klucza.

## Biblioteka i wiersz poleceń

```ts
import { fromWarsaw, Koleo } from "./src/kolej/index.ts";

const koleo = new Koleo({ email, password });
await koleo.search("Gdańsk Główny", "Tarnów", {
  after: fromWarsaw("2026-01-15T10:00"),
  direct: true,
});
await koleo.raw("/dowolny/endpoint", { auth: true });
```

```sh
bun run kolej szukaj "Gdańsk Główny" Tarnów --bezposrednie
```

## Ograniczenia

- API Koleo jest nieoficjalne i może się zmienić bez ostrzeżenia. API PKP PLK jest oficjalne.
- Cena nie oznacza miejsca siedzącego. O miejscu mówi tylko `free_seats`.
- PKP Intercity odrzuca zapytania spoza przeglądarki, więc miejsca w ich pociągach sprawdzamy przez Koleo.

`bun run check` sprawdza typy, lint i format, a `bun run test` uruchamia testy bez sieci.
