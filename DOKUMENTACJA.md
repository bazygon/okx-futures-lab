# Kompletna Dokumentacja — OKX Futures Lab

## Wersja 3.1 · testy do udostępnienia

[Otwórz Heikin Ashi + Supertrend 2/3](https://bazygon.github.io/okx-futures-lab/#ha23) lub wybierz skrót na pierwszym ekranie. Formularz ustawi 1 min, 7 dni, 100 USD, 3×, 80% bieżącego salda i wyjścia na przecięciach. Sygnały liczymy na Heikin Ashi z okresem ATR 2 i mnożnikiem 3. Symulacja korzysta z cen otwarcia następnej zwykłej świecy i uwzględnia poślizg 3 pb oraz prowizję 5 pb na stronę. Bez fundingu. Tryb samych przecięć pomija też likwidację, SL i TP. To przykład techniczny, bez gwarancji zysku.

1. Wybierz walutę i „Uruchom backtest” lub „Porównaj 5 walut”. BTC, ETH, SOL, ADA i PEPE dostają osobne salda. Kliknij „Pokaż”, a potem wiersz transakcji, aby zobaczyć jej otwarcie i zamknięcie.
2. Przycisk HA 2/3 zmienia strategię, interwał i tryb wyjścia. Przycisk „Ustaw przykład za 100 USD” przywraca również parametry kapitału i kosztów.
3. Aby powtórzyć okres na innym urządzeniu, wpisz koniec UTC w „Koszty i koniec okresu”. Bez daty okno przesuwa się wraz z czasem. Kliknij „Kopiuj link z ustawieniami”. Link zawiera parametry symulacji, w tym testowy kapitał. Nie zawiera danych Demo, historii, kluczy ani wyników. Otwiera formularz bez uruchamiania transakcji.

[LAB · 8 portfeli](https://bazygon.github.io/okx-futures-lab/#lab) porównuje strategie na 5 rynkach, przy 15 min i 40 000 USD na każdy wariant. Po uruchomieniu liczy 60 dni historii, a osobno nowe świece w otwartej karcie. Modele regresji logistycznej są dopasowywane w osobnym wątku przeglądarki. Po powrocie kliknij „Wznów LAB”. Wyniki LAB są zapisywane lokalnie w IndexedDB i nie są częścią eksportu Demo. Działanie zależy od publicznych danych OKX. Aplikacja nie łączy się z prywatną stacją ani z rachunkiem giełdowym.

Witaj w przewodniku użytkownika aplikacji **OKX Futures Lab** — narzędzia do testowania wskaźników technicznych i bezpiecznej symulacji handlu na kontraktach wieczystych OKX (`USDT-SWAP`).

---

## 1. Jak to działa? (Zero serwera, zero ryzyka)

- Aplikacja działa **w całości w Twojej przeglądarce**.
- Pobiera aktualne ceny i historyczne świece bezpośrednio z **publicznego API OKX** (`www.okx.com`, awaryjnie `openapi.okx.com`).
- **Nie składa prawdziwych zleceń** i **nie wymaga żadnych kluczy API ani logowania**.
- Każdy użytkownik (na swoim komputerze / telefonie / w swojej przeglądarce) ma **osobne, prywatne dane** (saldo Demo, otwarte pozycje, testy, ustawienia). Dane dwóch różnych osób **nigdy się ze sobą nie mieszają**.

> **Ważne:** Ponieważ wszystko działa w przeglądarce, automatyczne otwieranie/zamykanie pozycji na koncie Demo działa wtedy, gdy karta ze stroną jest otwarta. Po zamknięciu i ponownym otwarciu strony wszystkie Twoje pozycje, saldo i historia wracają na swoje miejsce.

---

## 2. Szybki start w 4 krokach

1. **Szybki test** — wybierz okres (np. `3 dni` lub `7 dni`), dźwignię, zaznacz interwały (`1m`, `5m`, `15m`) i kliknij **„Ustaw najlepszy filtr”**. Aplikacja przetestuje 6 walut i 20 strategii na prawdziwych świecach OKX.
2. **Sprawdź wykres** — kliknij dowolny wiersz w rankingu. Obejrzyj przecięcia linii, zmień świece na **Heikin Ashi**, przybliż kółkiem myszy i sprawdź inne interwały (`1m` – `1D`).
3. **Skopiuj do Demo** — kliknij **„Demo”** przy wybranej strategii, aby wysłać ją do zakładki **Monitor (Demo)**.
4. **Podziel kapitał na 5 pozycji i włącz symulację** — w **Monitor (Demo)** ustaw podział kapitału (domyślnie **Równy podział: 20% na każdą z 5 walut**), kliknij **„Zapisz ustawienia Demo”**, a następnie **„Włącz auto DEMO”** w panelu bocznym.

---

## 3. Opis zakładek

### ▶ Szybki test
- **Ustaw najlepszy filtr** — uruchamia prawdziwy test porównawczy dla `BTC, ETH, SOL, XRP, DOGE, ADA` na wybranych interwałach i 20 wskaźnikach.
- **Testuj wybraną walutę** — szybki test jednej wybranej pary i wskaźnika.
- **Ranking** — można sortować po każdej kolumnie, filtrować po interwale oraz przełączać widok: *Najlepsze ogólnie* / *Najlepsze wg interwałów*.
- **Podgląd wykresu** — kliknij wiersz, aby zobaczyć interaktywny wykres z wyjaśnieniem *dlaczego strategia wygrała* oraz listą transakcji.

### ◈ Monitor (Demo)
- Obsługuje **maksymalnie 5 walut jednocześnie** (domyślnie: BTC, ETH, SOL, XRP, DOGE).
- Zawiera **Podział kapitału na max 5 pozycji** (szczegóły w punkcie 5).
- Wyświetla wykres na żywo z możliwością niezależnej zmiany **interwału czasowego**, typu świec (**Klasyczne / Heikin Ashi**) i zoomu.
- **Alerty dźwiękowe i lektor PL** — powiadomienia o zbliżeniu linii (np. gdy odległość spadnie poniżej `0.12%`), sygnale `LONG`/`SHORT` i zamknięciu pozycji. Kliknij najpierw **„Testuj dźwięk”**, aby przeglądarka pozwoliła odtwarzać audio.

### ▤ Pozycje i historia
- Pokazuje aktualnie otwarte pozycje Demo (z żywym PnL netto) oraz pełną historię zamkniętych transakcji.
- Pozwala zamknąć pojedynczą pozycję, zamknąć wszystkie albo wyeksportować historię do pliku **CSV** (do Excela / Google Sheets).

### ⚡ AutoTest
- Zaawansowane masowe porównanie **do 12 własnych walut** × wiele interwałów × wszystkie 20 strategii.
- Posiada filtry (waluta, interwał, wyszukiwarka nazwy), eksport CSV, historię zapisanych uruchomień oraz **wbudowany podgląd wykresu** bezpośrednio w zakładce AutoTest.

### ◉ Backtesty
- Dokładny test pojedynczej waluty na okresie od **1 dnia do 4 lat** (limit bezpieczeństwa: `26 000` świec na jeden test).
- Rysuje interaktywny wykres ceny ze znacznikami transakcji, osobną **krzywą kapitału** oraz porównuje tryb *procent składany* vs *stała pozycja*.
- Zapisuje wyniki w lokalnej bazie przeglądarki (`IndexedDB`).

### 📘 Dokumentacja
- Pełna instrukcja dostępna w każdym momencie wewnątrz aplikacji.

---

## 4. Jak korzystać z ulepszonych wykresów?

Na **każdym** wykresie (w zakładkach *Szybki test*, *Monitor Demo*, *AutoTest* i *Backtesty*) działają te same wygodne narzędzia:

| Funkcja | Jak użyć |
|---|---|
| **Przybliżanie / oddalanie** | Przyciski **`+` / `−`**, **kółko myszy** (zoom dokładnie w miejscu kursora!), lista (`30` / `60` / `120` / `240` / `500` / `1000` / `Wszystkie`) lub gest **pinch** na telefonie. |
| **Przesuwanie w czasie** | Złap wykres myszką/palcem i przeciągnij, użyj paska przewijania albo przycisków `|◀ Start`, `◀`, `▶`, `Teraz ▶|`. |
| **Reset widoku** | **Podwójne kliknięcie** w wykres. |
| **Heikin Ashi / Klasyczne** | Lista wyboru typu świec nad wykresem — przełącza natychmiast **dla każdej strategii** (nawet zwykłego EMA i MACD!). |
| **Interwał czasowy** | Lista `1m` / `5m` / `15m` / `1H` / `4H` / `1D` bezpośrednio nad wykresem — pozwala od razu przybliżyć lub oddalić perspektywę i zobaczyć przecięcia. |
| **Dokładny moment przecięcia** | Małe **świecące kółko** oznacza dokładny punkt przecięcia szybkiej i wolnej linii (lub zmianę kierunku Supertrend). |
| **Odległość do przecięcia (`Δ %`)** | Najedź kursorem na dowolną świecę — w prawym dolnym rogu pod wykresem zobaczysz `Δ: X.XXX%` (im bliżej `0.000%`, tym bliżej przecięcia). |
| **Znaczniki transakcji** | `B LONG` = wejście kupno · `S SHORT` = wejście sprzedaż · `⇄ LONG/SHORT` = jednoczesne zamknięcie i odwrócenie pozycji · przerywana linia łączy wejście z wyjściem (zielona = zysk, czerwona = strata). |

---

## 5. Podział kapitału na max 5 pozycji (Konto Demo)

Aby otworzyć **jednocześnie 5 pozycji** (a nie jedną, która zjada cały kapitał), w zakładce **Monitor (Demo)** ustaw tryb wielkości pozycji **„Podział na sloty”** i wybierz jeden z 3 sposobów podziału:

1. **Równy podział (Auto)** — aplikacja sama dzieli kapitał po równo na liczbę slotów (`maks. pozycji`).
   - Przykład: Kapitał `40 000 USD`, `5` pozycji, poduszka `80 / 20` (aktywne `32 000 USD`, rezerwa `8 000 USD`):
     - każda z 5 pozycji otrzymuje `20%` aktywnego kapitału = **`6 400 USD` depozytu (margin)**,
     - przy dźwigni `10×` to **`64 000 USD` nominału** na jedną walutę,
     - wszystkie 5 pozycji mieszczą się jednocześnie bez błędu „za mały margin”.
2. **Własny % na pozycję** — ręcznie wybierasz procent na każdą otwieraną pozycję (szybkie przyciski: `20%`, `25%`, `33%`, `50%`, `100%`).
3. **Własny podział dla każdej waluty** — wpisujesz osobny `%` dla każdej z 5 walut (np. BTC `30%`, ETH `25%`, SOL `20%`, XRP `15%`, DOGE `10%`). Pasek na żywo pokazuje łączne wykorzystanie kapitału i ostrzega, jeśli suma przekroczy `100%`.

### Co oznacza „Poduszka (wjazd / rezerwa)”?
- `80 / 20` — maksymalnie `80%` salda pracuje w pozycjach, a `20%` zostaje jako bezpieczna rezerwa (chroni przed brakiem środków po serii strat i prowizjach).
- `100% FULL` — `100%` salda pracuje w pozycjach.

---

## 6. Dostępne wskaźniki i strategie (20 presetów)

| Rodzina | Presety | Jak generuje sygnał? |
|---|---|---|
| **EMA — samo przecięcie** | `5/10`, `9/21`, `12/26`, `20/50`, `34/89`, `50/200` | **LONG:** szybka EMA przecina wolną od dołu · **SHORT:** od góry. |
| **Heikin Ashi + Supertrend** | `4/1.0`, `4/1.4`, `10/2.0`, `10/3.0` | Supertrend liczony na wygładzonych świecach Heikin Ashi. Zmiana koloru = sygnał. |
| **Heikin Ashi + EMA** | `9/21`, `21/50` | Przecięcie EMA liczone na cenach zamknięcia świec Heikin Ashi. |
| **MACD** | `12/26/9`, `5/13/5` (szybki) | Przecięcie linii MACD z linią Signal (wyświetlane w dolnym sub-wykresie). |
| **EMA + ADX** | `9/21 + ADX 20`, `20/50 + ADX 25` | Przecięcie EMA przepuszczane tylko wtedy, gdy trend jest wystarczająco silny (`ADX ≥ próg`). |
| **EMA + VWAP** | `9/21 + VWAP`, `20/50 + VWAP` | LONG tylko powyżej dziennego VWAP, SHORT tylko poniżej. |
| **EMA + Trend HTF** | `9/21 + Trend HTF` | Przecięcie EMA zgodne z kierunkiem trendu na wyższym interwale (np. `1m` sprawdza `5m`, `5m` sprawdza `15m`). |

### Tryby wyjścia
- **Tylko przecięcia (bez SL/TP)** — pozycja trwa aż do przeciwnego przecięcia linii i wtedy się odwraca.
- **Przecięcie + Stop Loss** — przecięcie odwraca pozycję, a dodatkowy Stop Loss odcina duże straty.
- **Przecięcie + SL / TP** — przecięcie, Stop Loss oraz Take Profit (R:R `2:1`).
- **Tylko SL / TP** — zamyka wyłącznie na Stop Loss lub Take Profit.

---

## 7. Pamięć danych i separacja użytkowników (FAQ)

**Czy strona pamięta moje dane po odświeżeniu?**
Tak! Saldo Demo, otwarte pozycje, historia, ustawienia podziału kapitału, nazwa profilu lokalnego, backtesty i wyniki AutoTestu zapisują się automatycznie w Twojej przeglądarce (`localStorage` + `IndexedDB`).

**Czy jak wejdzie mój wujek na swoim komputerze / IP, to zobaczy moje dane?**
**Nie.** Wasze dane są całkowicie oddzielne. Każdy komputer i każda przeglądarka ma własny lokalny magazyn danych. Możecie testować różne strategie i prowadzić osobne konta Demo bez żadnego konfliktu.

**Jak przenieść moje testy na inny komputer lub zrobić kopię?**
W lewym panelu w sekcji **Twój profil lokalny** kliknij **Eksport JSON** — pobierze się plik kopii. Na drugim komputerze kliknij **Import**.

**Czy wyczyszczenie ciasteczek / danych przeglądarki usunie moje testy?**
Tak, dlatego warto co jakiś czas pobrać kopię **Eksport JSON**.

**Dlaczego niektóre wykresy mają mało świec na okresie 1 roku przy interwale 1m?**
Jeden rok świec 1-minutowych to ponad 525 000 świec. Dla płynności przeglądarki pojedynczy test ma limit `26 000` świec (dla `1m` to ok. 18 dni, dla `5m` ok. 90 dni, dla `15m` ok. 270 dni, dla `1H` ponad 2 lata, dla `4H` i `1D` pełne 4 lata).

**Czy symulacja uwzględnia prowizje i poślizg?**
Tak. Domyślnie `0.05%` prowizji (5 bps) na każdą stronę oraz `0.02%` poślizgu (2 bps). Wynik **Netto** uwzględnia wszystkie koszty, a **Brutto** pokazuje wynik samych ruchów ceny.

---

*Aplikacja służy wyłącznie do nauki, testów i symulacji. Nie stanowi porady inwestycyjnej.*
