# OKX Futures Lab — Symulator i Tester Strategii Futures (Online)

## Wersja 3.1 · testy do udostępnienia

[Otwórz Heikin Ashi + Supertrend 2/3](https://bazygon.github.io/okx-futures-lab/#ha23) lub wybierz skrót na pierwszym ekranie. Formularz ustawi 1 min, 7 dni, 100 USD, 3×, 80% bieżącego salda i wyjścia na przecięciach. Sygnały liczymy na Heikin Ashi z okresem ATR 2 i mnożnikiem 3. Symulacja korzysta z cen otwarcia następnej zwykłej świecy i uwzględnia poślizg 3 pb oraz prowizję 5 pb na stronę. Bez fundingu. Tryb samych przecięć pomija też likwidację, SL i TP. To przykład techniczny, bez gwarancji zysku.

1. Wybierz walutę i „Uruchom backtest” lub „Porównaj 5 walut”. BTC, ETH, SOL, ADA i PEPE dostają osobne salda. Kliknij „Pokaż”, a potem wiersz transakcji, aby zobaczyć jej otwarcie i zamknięcie.
2. Przycisk HA 2/3 zmienia strategię, interwał i tryb wyjścia. Przycisk „Ustaw przykład za 100 USD” przywraca również parametry kapitału i kosztów.
3. Aby powtórzyć okres na innym urządzeniu, wpisz koniec UTC w „Koszty i koniec okresu”. Bez daty okno przesuwa się wraz z czasem. Kliknij „Kopiuj link z ustawieniami”. Link zawiera parametry symulacji, w tym testowy kapitał. Nie zawiera danych Demo, historii, kluczy ani wyników. Otwiera formularz bez uruchamiania transakcji.

[LAB · 8 portfeli](https://bazygon.github.io/okx-futures-lab/#lab) porównuje strategie na 5 rynkach, przy 15 min i 40 000 USD na każdy wariant. Po uruchomieniu liczy 60 dni historii, a osobno nowe świece w otwartej karcie. Modele regresji logistycznej są dopasowywane w osobnym wątku przeglądarki. Po powrocie kliknij „Wznów LAB”. Wyniki LAB są zapisywane lokalnie w IndexedDB i nie są częścią eksportu Demo. Działanie zależy od publicznych danych OKX. Aplikacja nie łączy się z prywatną stacją ani z rachunkiem giełdowym.

Interaktywna aplikacja webowa do testowania wskaźników technicznych i symulacji handlu na żywo na kontraktach **OKX USDT-SWAP**. Działa **w 100% w przeglądarce** (bez serwera, bez instalacji, bez kluczy API), korzystając bezpośrednio z publicznego API OKX.

## Najważniejsze funkcje

- **Szybki test i dobór najlepszego filtra** — porównaj jednocześnie 6 walut × wybrane interwały × 20 strategii (EMA, Heikin Ashi + Supertrend, Heikin Ashi + EMA, MACD, EMA+ADX, EMA+VWAP, EMA+Trend HTF).
- **Monitor rynku (Konto Demo)** — do **5 walut jednocześnie**, skaner na żywo, alerty dźwiękowe (oraz opcjonalny lektor PL) przy zbliżeniu linii, sygnale i zamknięciu pozycji.
- **Podział kapitału na max 5 pozycji** — tryb równego podziału (`100% ÷ liczba slotów`), stałego `%` na pozycję albo **własny podział `%` dla każdej z 5 walut** (z poduszką bezpieczeństwa `wjazd / rezerwa`).
- **Ulepszone wykresy w każdej zakładce** (`Szybki test`, `Monitor Demo`, `AutoTest`, `Backtesty`):
  - przybliżanie / oddalanie (`+`/`−`, kółko myszy w punkcie kursora, gest pinch na telefonie, wybór `30 / 60 / 120 / 240 / 500 / 1000 / Wszystkie`),
  - płynne przesuwanie myszą, palcem lub paskiem przewijania,
  - natychmiastowe przełączanie **Świece klasyczne ↔ Heikin Ashi**,
  - **wybór interwału czasowego (`1m`, `5m`, `15m`, `1H`, `4H`, `1D`)** bezpośrednio nad każdym wykresem,
  - krzyżyk (crosshair) z osią ceny/czasu, podgląd odległości między liniami (`Δ %`), świecące kółka w dokładnym miejscu przecięcia oraz czytelne markery `B` / `S` / `⇄`.
- **AutoTest** — masowe porównanie wielu walut, interwałów i wszystkich 20 strategii z filtrowaniem, eksportem CSV oraz wbudowanym podglądem wykresu.
- **Radar ML** — skaner trendów (`15m`, `1H`, `4H`) dla 18 płynnych rynków OKX z regresją logistyczną (`↑ %`), znacznikiem zmian (`✦`), wykresem 48 świec i lokalnym zapisem obserwacji.
- **Pasek narzędzi wykresu (Chart Desk)** — w zakładce `Monitor (Demo)`: przełącznik dowolnego wskaźnika bez zmiany planu, **`VWAP UTC`**, **`ATR 14`**, **`CVD 1m`** (z publicznych transakcji OKX), **`Zestaw 1m`**, **`Dobierz wskaźnik do trendu`** (`ADX 14`), skok do **`Przecięcia`** oraz suwaki wysokości wykresu.
- **Backtesty** — szczegółowy test wybranej waluty (1 dzień – 4 lata), krzywa kapitału, pełna tabela transakcji z przejściem do momentu wejścia na wykresie oraz historia zapisanych testów.
- **Przewodnik `❓ Jak to działa` oraz dokumentacja** — opis każdego przycisku, słownik pojęć, wyszukiwarka oraz instrukcja zapisywania i przenoszenia danych (`Eksport / Import JSON`).

## Prywatność i separacja danych użytkowników

Każda osoba otwierająca stronę ma **własne, całkowicie odizolowane dane** zapisane wyłącznie w jej przeglądarce (`localStorage` + `IndexedDB`).

- Twoje saldo Demo, otwarte pozycje, strategia, testy i historia **nie mieszają się** z danymi innych użytkowników (np. na innym komputerze, telefonie lub w innej przeglądarce).
- Aplikacja **nie wymaga rejestracji**, **nie używa kluczy API** i **nie składa prawdziwych zleceń** na giełdzie.
- Możesz w każdej chwili zapisać kopię swoich danych do pliku **JSON (Eksport)** i przenieść ją na inny komputer (**Import**).

## Pełna instrukcja obsługi

Zobacz [DOKUMENTACJA.md](DOKUMENTACJA.md) lub otwórz zakładkę **Dokumentacja** bezpośrednio na stronie.

## Ważna uwaga

Projekt służy wyłącznie do celów edukacyjnych, analitycznych i symulacji (PAPER). Wyniki historyczne nie gwarantują przyszłych zysków. Aplikacja pobiera publiczne dane rynkowe z `www.okx.com` (z automatycznym fallbackiem do `openapi.okx.com`).
