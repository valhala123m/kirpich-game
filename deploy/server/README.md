# Сайт аналитики «Кирпича» на сервере (Ubuntu 24.04, systemd)

Схема: Node.js-приёмник и дашборд на `127.0.0.1:8796` (порт `8797` — только
`/collect`, наружу не публикуется) + тот же именованный Cloudflare Tunnel
`swich-zakenl2`, что и у проекта swich. В туннель добавлен hostname
`kirpich.zakenl2valakas.xyz → http://127.0.0.1:8796`.

**Сайт:** https://kirpich.zakenl2valakas.xyz/ — открывается с телефона/ПК,
закрыт паролем администратора (`ADMIN_KEY` из `kirpich.env`). Игра отправляет
события на `POST https://kirpich.zakenl2valakas.xyz/collect?k=<INGEST_KEY>`.
Работает 24/7 без домашнего компьютера; nginx и проект swich не затронуты.

С версии игры 1.1 на этом же домене опубликована **публичная браузерная игра**
(актуальная версия — 1.7.2: приватность аналитики по opt-in без IP/геолокации, CSP/HSTS/COOP/CORP на `/play/` и в админке, rate limit для `/collect`, обезличенный архив и retention 90 дней, политика/доступность, TOTP для админки; мастерская, музыка и возврат в меню сохранены):
https://kirpich.zakenl2valakas.xyz/play/ — она доступна без пароля, в отличие от
панели на `/`. Файлы игры лежат в `/opt/kirpich-analytics/game/`.

- код: `/opt/kirpich-analytics/server.mjs`, `/opt/kirpich-analytics/dashboard.html`;
- сервис: `kirpich-analytics.service` (пользователь `kirpich`, автозапуск, `Restart=always`);
- конфиг: `/etc/kirpich-analytics/kirpich.env` (root:kirpich, 640);
- база: `/var/lib/kirpich-analytics/events.jsonl` (JSONL, дописывается построчно);
- туннель: `/etc/cloudflared/swich.yml` (резервная копия `swich.yml.bak-kirpich-20261226`),
  сервис `cloudflared-swich` перезапускается после правки конфига;
- DNS: CNAME `kirpich.zakenl2valakas.xyz` → `421b3463-5df5-47e6-91e4-185ffa8e6ff8.cfargotunnel.com`,
  proxied by Cloudflare.

## Установка / обновление

```bash
# на домашнем ПК из корня проекта: скопировать файлы на сервер
scp analytics/server.mjs root@167.172.45.47:/tmp/kirpich-server.mjs
scp analytics/dashboard.html root@167.172.45.47:/tmp/kirpich-dashboard.html
scp analytics/icons.js root@167.172.45.47:/tmp/kirpich-icons.js
scp deploy/server/kirpich.env root@167.172.45.47:/tmp/kirpich.env
scp deploy/server/kirpich-analytics.service root@167.172.45.47:/tmp/kirpich-analytics.service
scp deploy/server/cloudflared-swich.yml root@167.172.45.47:/tmp/cloudflared-swich.yml
```

На сервере от root:

```bash
set -e
id kirpich >/dev/null 2>&1 || useradd --system --home-dir /var/lib/kirpich-analytics --shell /usr/sbin/nologin kirpich
install -d -m 755 /opt/kirpich-analytics
install -m 644 /tmp/kirpich-server.mjs /opt/kirpich-analytics/server.mjs
install -m 644 /tmp/kirpich-dashboard.html /opt/kirpich-analytics/dashboard.html
install -m 644 /tmp/kirpich-icons.js /opt/kirpich-analytics/icons.js
install -d -m 755 -o kirpich -g kirpich /var/lib/kirpich-analytics
install -d -m 750 -o root -g kirpich /etc/kirpich-analytics
install -m 640 -o root -g kirpich /tmp/kirpich.env /etc/kirpich-analytics/kirpich.env
install -m 644 /tmp/kirpich-analytics.service /etc/systemd/system/kirpich-analytics.service
cp -a /etc/cloudflared/swich.yml /etc/cloudflared/swich.yml.bak-kirpich-$(date +%Y%m%d-%H%M%S)
install -m 640 -o root -g cloudflared /tmp/cloudflared-swich.yml /etc/cloudflared/swich.yml
systemctl daemon-reload
systemctl enable --now kirpich-analytics
systemctl restart cloudflared-swich
rm -f /tmp/kirpich-* /tmp/cloudflared-swich.yml
```

> При обновлении кода не перезаписывайте `/etc/kirpich-analytics/kirpich.env`
> без необходимости: в нём боевые `INGEST_KEY` и `ADMIN_KEY`.

## Проверка и управление

```bash
systemctl status kirpich-analytics cloudflared-swich swich --no-pager
journalctl -u kirpich-analytics -n 50 --no-pager
curl -fsS http://127.0.0.1:8796/api/health
curl -fsS -H "Authorization: Bearer $ADMIN_API_TOKEN" https://kirpich.zakenl2valakas.xyz/api/stats | head -c 300
```

После включения TOTP `Authorization: Bearer $ADMIN_KEY` отклоняется. Для
скриптов задайте отдельный `ADMIN_API_TOKEN` в env; для ручной проверки
войдите в панель по паролю и коду TOTP.

Публичные эндпоинты:
- `GET /` — страница входа и дашборд (данные приходят по сессии после пароля+TOTP или по отдельному `Authorization: Bearer <ADMIN_API_TOKEN>`);
- `GET /play/` — публичная браузерная игра 1.7.2 (без пароля); `GET /play` → `301` на `/play/`.
  Отдаются только `index.html`, `style.css`, `game.js`, `analytics.js`, `analytics-config.js`
  по белому списку в `server.mjs`; остальные пути, включая `/play/server.mjs` и обходы
  каталога, получают `404`;
- `POST /api/login` — проверка пароля и выдача HttpOnly-cookie `kirpich_session` (по галочке «Запомнить меня» — на 30 дней, иначе сессионная); `POST /api/logout` — выход и отзыв токена; `GET /api/session` — проверка входа;
- `POST /collect?k=<INGEST_KEY>` — приём событий от игры (CORS только для своих origin, без пароля администратора);
- `GET /api/stats`, `/api/export.csv`, `/api/export.json` — только после входа (сессия или `ADMIN_API_TOKEN`);
- `GET /api/health` — краткий статус.

Токен сессии — HMAC-подпись от `ADMIN_KEY`; пароль в браузере не хранится. При смене `ADMIN_KEY` все старые cookie сразу перестают действовать. Отозванные через `/api/logout` токены сохраняются в `revoked-sessions.json` в data-каталоге и переживают рестарт. Без галочки «Запомнить меня» токен живёт 12 часов; с галочкой — 30 дней.

Бэкап: копия `/var/lib/kirpich-analytics/events.jsonl` (или `cp` после остановки сервиса).
Секреты в `deploy/server/kirpich.env` — рабочие; не публикуйте этот файл и не
передавайте папку проекта посторонним. При утечке смените `ADMIN_KEY`/`INGEST_KEY`
в `kirpich.env` на сервере, перезапустите сервис и пересоберите exe с новым `INGEST_KEY`.

## Публикация браузерной игры на /play/

Маршрут `/play/` появился в `analytics/server.mjs` вместе с релизом игры 1.1.
Папка с игрой по умолчанию — `game` рядом со `server.mjs`; если её нет (локальный
запуск из репозитория), берётся корень проекта. Папку можно задать явно:
`--game-dir <путь>` или переменной окружения `GAME_DIR`.

Обновление боевого сайта до 1.1 (выполнено 26.12.2026, backup `server.mjs.bak-20261226-171221`):

```bash
# с домашнего ПК из корня проекта — только пять файлов игры, без README/tests/desktop
ssh root@167.172.45.47 'rm -rf /tmp/kirpich-game-new && mkdir -m 755 /tmp/kirpich-game-new'
scp index.html style.css game.js analytics.js analytics-config.js root@167.172.45.47:/tmp/kirpich-game-new/
scp analytics/server.mjs root@167.172.45.47:/tmp/kirpich-server-new.mjs
```

На сервере от root:

```bash
set -euo pipefail
base=/opt/kirpich-analytics
ts=$(date +%Y%m%d-%H%M%S)
node --check /tmp/kirpich-server-new.mjs
rm -rf "$base/game.new" && mkdir -p "$base/game.new"
cp -a /tmp/kirpich-game-new/. "$base/game.new/"
chown -R root:root "$base/game.new"
find "$base/game.new" -type d -exec chmod 755 {} +
find "$base/game.new" -type f -exec chmod 644 {} +
[ ! -d "$base/game" ] || mv "$base/game" "$base/game.bak-$ts"
mv "$base/game.new" "$base/game"
cp -a "$base/server.mjs" "$base/server.mjs.bak-$ts"
install -m 644 /tmp/kirpich-server-new.mjs "$base/server.mjs"
node --check "$base/server.mjs"
systemctl restart kirpich-analytics
sleep 1
systemctl is-active kirpich-analytics
curl -fsS http://127.0.0.1:8796/api/health
rm -rf /tmp/kirpich-game-new /tmp/kirpich-server-new.mjs
```

Проверка с домашнего ПК:

```powershell
node tests/web-game.mjs    # локальный сервер и маршрут /play/
node tests/site-live.mjs   # боевой HTTPS-сайт: SHA-256 файлов, защита админки, игра в Chrome
```

`tests/site-live.mjs` перед загрузкой страницы отключает аналитику в `localStorage`,
поэтому проверочный полёт не добавляет событий в статистику. В `analytics/data`
на сервере ничего не записывается; сервис и туннель при обновлении не
перенастраивались — использован уже существующий маршрут `kirpich.zakenl2valakas.xyz → 127.0.0.1:8796`.

Обновление только игры до 1.2 с музыкой (выполнено 26.12.2026, stamp `20261226-173140`):
`server.mjs` не менялся, сервис не перезапускался — заменена только папка
`/opt/kirpich-analytics/game/` (старая сохранена как `game.bak-20261226-173140`).
В `index.html` ссылки на стили, игру и аналитику помечены `?v=1.2`, поэтому после
перезагрузки страницы браузер не использует старый кэш `game.js`; сервер разбирает
`url.pathname` и отдаёт ассеты с тем же белым списком. После выкладки выполнен
`node tests/site-live.mjs`: SHA-256 всех пяти файлов совпал, а в Chrome после первого
клика запустился аудиоконтекст, первый такт и 22 ноты музыки.

Исправление мобильного звука 1.3 (выполнено 26.12.2026, stamp `20261226-174401`):
`server.mjs`, systemd и туннель снова не менялись, сервис не перезапускался;
заменена только папка `/opt/kirpich-analytics/game/` (предыдущая версия 1.2
сохранена как `game.bak-20261226-174401`). В `index.html` версия ассетов поднята
до `?v=1.3`, в `game.js` добавлены `Sound.unlock()` в `pointerdown`/`touchstart`
(тихий сэмпл-«прогрев» прямо в жесте) и `resume()` для любых состояний, кроме
`running` (лечит `interrupted` в iOS/WebView). Проверка: `node tests/mobile-audio.mjs`
запускает Chrome без флага autoplay-поблажки и тапает настоящими touch-событиями:
до касания аудиоконтекста нет, первый тап даёт `running`, `primed: true` и первый
такт; в полёте идут такты и ноты, пауза тапом даёт 0.16, «Продолжить» — 0.62.
Затем `node tests/site-live.mjs` подтвердил SHA-256 всех пяти файлов 1.3 на боевом
сайте, запуск музыки после клика, два очка автоигрока и отсутствие ошибок JS.

Обновление громкости и мобильной разблокировки 1.4 (выполнено 26.12.2026, stamp `20261226-175747`):
`server.mjs` и сервис снова не менялись; заменена только папка `game/`
(предыдущая версия 1.3 сохранена как `game.bak-20261226-175747`). В `game.js`:
мастер-громкость 0.68, уровни музыки меню/полёт 0.82, пауза 0.22, падение 0.48,
поражение 0.55; `Sound.unlock()` повторяется на `touchend`, `click` и при возврате
во вкладку, пока контекст не `running`; после старта с выключенным динамиком
показывается подсказка. В `index.html` добавлены строка «версия 1.4» и
`#soundTip`; ссылки на ассеты — `?v=1.4`; в `style.css` — стили строки версии и
подсказки. Проверено: `tests/music.mjs` (15 проверок, включая подсказку),
`tests/mobile-audio.mjs` (6 проверок, строгий autoplay), `tests/web-game.mjs`,
`tests/site-live.mjs` (SHA-256, `buildLine: "версия 1.4"`, уровень 0.82), `tests/mobile.mjs`;
самопроверка `Кирпич.exe 1.4` — `ok: true`.

Режим `playback` для беззвучного iPhone 1.5 (выполнено 27.12.2026, stamp `20261227-154453`):
`server.mjs`, сервис и туннель не менялись; заменена только папка `game/`
(предыдущая версия 1.4 — `game.bak-20261227-154453`). В `game.js` добавлена
`applyAudioSession()`: при создании/возобновлении звука и включённом динамике
выставляется `navigator.audioSession.type = 'playback'` (AudioSession API Safari 16.4+);
при mute — `auto`, при возврате звука — снова `playback`. Это переводит Web Audio
в категорию медиаплеера, и музыка играет даже с включённым боковым переключателем
«Без звука», как у YouTube; на iOS старше 16.4 API отсутствует, там беззвучный
режим по-прежнему глушит веб-звук. В `index.html` версия строки/ассетов — 1.5 (`?v=1.5`).
Проверено: `tests/mobile-audio.mjs` (9 проверок с заглушкой `navigator.audioSession`:
`auto → playback → auto → playback`), `tests/music.mjs`, `tests/web-game.mjs`,
`tests/site-live.mjs` (SHA-256 файлов 1.5, строка «версия 1.5», музыка после клика);
самопроверка `Кирпич.exe 1.5` — `ok: true`.

«Кирпичная мастерская» 1.6 (выполнено 27.12.2026, stamp `20261227-162323`):
`server.mjs`, systemd и туннель не менялись; заменена только папка `game/`
(предыдущая версия 1.5 сохранена как `game.bak-20261227-162323`). В `game.js`
добавлены внутриигровые кирпичики (начисление по итогам полёта, бонусы за рекорд
и первый полёт дня, бонус старым игрокам), инвентарь в `localStorage`, три
товарных облика (`SHOP_SKINS`), два платных следа (`TRAILS`), три платных
аксессуара (`ACCESSORIES`) и их отрисовка/частицы; `screenWardrobe` стала
мастерской с вкладками «Облики / Аксессуары / Следы», кошельком и покупкой.
В `index.html` — строка «версия 1.6» и `?v=1.6`, в `style.css` — стили кошелька,
вкладок, ценников и награды. `Program.cs` самопроверки обновлён под новую
мастерскую (9 обликов, 3 вкладки, 4 аксессуара). Проверки: новый `tests/shop.mjs`
(28 проверок: реальный заработок 16 кирпичиков за 6 очков, покупки и нехватка
средств, переэкипировка, все товары, сохранение после перезагрузки, полёт в
неоновом облике с ушанкой и пузырями); `tests/progress.mjs`, `tests/mobile.mjs`,
`tests/interactions.mjs`, `tests/music.mjs`, `tests/mobile-audio.mjs`,
`tests/web-game.mjs`, `tests/site-live.mjs` (SHA-256 файлов 1.6, строка
«версия 1.6», 9 обликов/8 закрыты на чистом старте, музыка после клика) — без
ошибок; самопроверка `Кирпич.exe 1.6` — `ok: true`, `collectionsOk: true`,
`playingOk: true`, `overOk: true`.

Возврат в меню 1.6.1 (выполнено 27.12.2026, stamp `20261227-163644`):
`server.mjs`, systemd и туннель не менялись; заменена только папка `game/`
(предыдущая версия 1.6 сохранена как `game.bak-20261227-163644`). В `index.html`
на экране поражения добавлены кнопка `#btnMenu` «В меню» и flex-обёртка
`.over-actions`, в паузе — `#btnPauseMenu` «В меню»; в `style.css` — стили
`.btn-quiet`/`.over-actions`; в `game.js` — `returnToMenu()` (очищает поле,
возвращает `state='menu'`, сохраняет рекорд, кирпичики и покупки), `Esc` на
экране поражения ведёт в меню, а `Esc`/`P` на паузе по-прежнему продолжают
полёт; возврат из паузы отменяет незавершённый полёт без награды. Версия
строки/ассетов — 1.6.1 (`?v=1.6.1`), `AssemblyVersion` — 1.6.1.0.
Проверено: новый `tests/menu-return.mjs` (12 проверок: обе кнопки на экране
поражения, Escape, возврат кликом, «В меню» из паузы, сохранение кошелька и
рекорда, отсутствие дубля дневного бонуса, повторный старт);
`tests/mobile.mjs` (тап «В меню» с экрана поражения, затем мастерская
открывается тапом и показывает кошелек 16); `tests/interactions.mjs`,
`tests/music.mjs`, `tests/mobile-audio.mjs`, `tests/web-game.mjs`,
`tests/progress.mjs`, `tests/shop.mjs` — все проверки; `tests/site-live.mjs` —
все проверки (SHA-256 файлов 1.6.1, `buildLine: "версия 1.6.1"`, мастерская 9/8,
музыка после клика, 2 очка автоигроком). Самопроверка `Кирпич.exe 1.6.1` —
`ok: true`, `collectionsOk: true`, `playingOk: true`, `overOk: true`.

Версия 1.7.0 — приватность, заголовки и доступность (выполнено 29.12.2026, stamp `20261229-163953`):
заменены папка `game/` и `server.mjs`; сохранены `game.bak-20261229-163953` и
`server.mjs.bak-20261229-163953`; сервис перезапущен. В `analytics.js`: аналитика
по умолчанию выключена (opt-in в `brick-flight-analytics-on-v1`), DNT = отказ,
`app_open` отправляется только после согласия; удалены запросы к `ipwho.is` и
сбор расширенного отпечатка (IP/гео/GPU/Client Hints/батарея/экран/UA/cookies);
профиль — ОС, браузер, оболочка, язык/локаль, `reducedMotion`, mobile/deviceKind;
старые очереди при выключенной аналитике очищаются; серверные first-party cookies
не пишутся без согласия. В `server.mjs`: CORS только для своих origin
(`https://kirpich.zakenl2valakas.xyz`, `https://kirpich.local`, loopback для
тестов), удалён PNA; `/collect` ограничен 120 запросами и 600 событиями в минуту
с IP; сервер больше не сохраняет `net`/IP; CSP/HSTS(includeSubDomains)/XFO/
Permissions-Policy/COOP/CORP добавлены на `/play/`, CSS/JS, `/`, `/api/*`;
сессии админа — случайный `sid` + HMAC v2, отозванные токены сохраняются в
`revoked-sessions.json` в data-каталоге и переживают рестарт. В `game.js`/`index.html`:
`viewport` больше не запрещает zoom, CSP-meta для WebView2, настоящие `role=dialog`
у мастерской/достижений/паузы/поражения, focus-trap и возврат фокуса, live-регионы
счёта/паузы/итога, `aria-label` меню и карточек совмещены с видимым текстом,
контрастные токены и мобильные шрифты/цели касания увеличены, h1 на экранах,
`aria-live` у подсказки мастерской. `analytics-config.gameVersion = "1.7.0"`.
Проверки: `tests/analytics.mjs` (новые opt-in/минимизация/CORS-проверки),
`tests/site-auth.mjs`, `tests/shop.mjs` (28), `tests/progress.mjs`,
`tests/menu-return.mjs`, `tests/interactions.mjs`, `tests/mobile.mjs`,
`tests/mobile-audio.mjs`, `tests/music.mjs`, `tests/web-game.mjs`, `tests/site-live.mjs`,
`tests/playthrough.mjs`, `tests/visual.mjs` — проходят (mobile-audio один раз дал
тайминговый сбой первого touch-аудио, повторный запуск — PASS). Axe-core 4.14.1:
**0 подтверждённых нарушений в 13 состояниях** (desktop/mobile). Самопроверка
`Кирпич.exe 1.7.0` — `ok: true`, `collectionsOk: true`, `playingOk: true`,
`overOk: true`; exe 1 240 576 байт, ещё не подписан (следующий шаг SSDF/SLSA).

Версия 1.7.1 — очистка данных и доступность (выполнено 31.12.2026, stamp `20261231-074332`):
заменены `game/`, `server.mjs`, `dashboard.html`; добавлены `/privacy/` и
`/accessibility/` (папка `/opt/kirpich-analytics/legal/`), скрипт обслуживания
`/opt/kirpich-analytics/archive-maintenance.mjs` и systemd-таймер
`kirpich-analytics-archive.timer`. Сервер теперь отбрасывает legacy-поля
(`net`, IP/гео, GPU, Client Hints, батарея, экран, UA, cookie-метаданные) на
входе `/collect`, даже если их пришлёт старый клиент; дашборд и CSV больше не
содержат этих колонок; `/api/health` отдаёт только `{"ok":true}`; сессия без
«Запомнить меня» — 12 часов (галочка по умолчанию выключена).

```powershell
# 1. После выпуска v1.7.1 скопировать на сервер:
ssh root@167.172.45.47 'rm -rf /tmp/kirpich-game-new /tmp/kirpich-legal && mkdir -p /tmp/kirpich-game-new /tmp/kirpich-legal'
scp index.html style.css game.js analytics.js analytics-config.js root@167.172.45.47:/tmp/kirpich-game-new/
scp analytics/server.mjs root@167.172.45.47:/tmp/kirpich-server-new.mjs
scp analytics/dashboard.html root@167.172.45.47:/tmp/kirpich-dashboard-new.html
scp analytics/icons.js root@167.172.45.47:/tmp/kirpich-icons-new.js
scp legal\privacy.html legal\accessibility.html root@167.172.45.47:/tmp/kirpich-legal/
scp tools\analytics-archive-maintenance.mjs root@167.172.45.47:/tmp/kirpich-archive-maintenance.mjs
scp deploy\server\kirpich-analytics-archive.service deploy\server\kirpich-analytics-archive.timer root@167.172.45.47:/tmp/
```

На сервере от root:

```bash
set -e
stamp=$(date +%Y%m%d-%H%M%S)
systemctl stop kirpich-analytics
cp -a /opt/kirpich-analytics/game "/opt/kirpich-analytics/game.bak-$stamp"
cp -a /opt/kirpich-analytics/server.mjs "/opt/kirpich-analytics/server.mjs.bak-$stamp"
install -d -m 755 /opt/kirpich-analytics/game /opt/kirpich-analytics/legal
install -m 644 /tmp/kirpich-game-new/* /opt/kirpich-analytics/game/
install -m 644 /tmp/kirpich-server-new.mjs /opt/kirpich-analytics/server.mjs
install -m 644 /tmp/kirpich-dashboard-new.html /opt/kirpich-analytics/dashboard.html
install -m 644 /tmp/kirpich-icons-new.js /opt/kirpich-analytics/icons.js
install -m 644 /tmp/kirpich-legal/* /opt/kirpich-analytics/legal/
install -m 644 /tmp/kirpich-archive-maintenance.mjs /opt/kirpich-analytics/archive-maintenance.mjs
install -m 644 /tmp/kirpich-analytics-archive.service /etc/systemd/system/
install -m 644 /tmp/kirpich-analytics-archive.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now kirpich-analytics-archive.timer
systemctl start kirpich-analytics
rm -rf /tmp/kirpich-game-new /tmp/kirpich-legal
rm -f /tmp/kirpich-server-new.mjs /tmp/kirpich-dashboard-new.html /tmp/kirpich-icons-new.js
rm -f /tmp/kirpich-archive-maintenance.mjs /tmp/kirpich-analytics-archive.service /tmp/kirpich-analytics-archive.timer
```

Первый прогон обезличивания и проверка:

```bash
systemctl start kirpich-analytics-archive.service
systemctl is-active kirpich-analytics
systemctl list-timers kirpich-analytics-archive.timer --no-pager
curl -fsS http://127.0.0.1:8796/api/health
curl -fsS http://127.0.0.1:8796/privacy/ | head -c 120
curl -fsS http://127.0.0.1:8796/accessibility/ | head -c 120
```

Таймер запускает обслуживание ежедневно в 04:20 (по времени сервера). На время
замены `events.jsonl` сервис останавливается и обязательно поднимается снова.
Перед `--apply` вручную сервис нужно остановить; `--dry-run` (по умолчанию)
ничего не меняет. После обезличивания не сохраняйте резервные копии старого
архива с IP/гео: они снова создадут риск хранения. Подробности и тесты —
в [PRIVACY.md](../../PRIVACY.md) и [ACCESSIBILITY.md](../../ACCESSIBILITY.md).

Фактический результат развёртывания 1.7.1: сервис `kirpich-analytics` и таймер
`kirpich-analytics-archive.timer` активны; `/api/health` отдаёт `{"ok":true}`;
`/privacy/` и `/accessibility/` — 200. Боевой `tests/site-live.mjs` — 15/15:
пять файлов игры совпали по SHA-256, версия в меню 1.7.1, диалог «о данных»
открывается с фокусом, мастерская и полёт работают. Архив до обезличивания
содержал 299 событий / 228 159 байт; после — 299 событий / 97 385 байт,
296 событий изменено, 294 top-level `net` удалено, повторный dry-run дал
`eventsScrubbed: 0`. Резервная копия `/root/kirpich-events.pre-scrub-20261231.jsonl`
уничтожена `shred -u`; других копий архива в `/root`, `/opt`, `/var/lib`, `/tmp`
не найдено. Подробности — в
[audit/kirpich/remediation-1.7.1.md](../../audit/kirpich/remediation-1.7.1.md)
и [audit/kirpich/evidence/archive-sanitization-1.7.1.json](../../audit/kirpich/evidence/archive-sanitization-1.7.1.json).

## Двухфакторная защита админки (TOTP, с 1.7.2)

Сервер поддерживает TOTP без внешних зависимостей. Пока `ADMIN_TOTP_SECRET`
не задан, вход работает по паролю и Bearer `ADMIN_KEY` (как раньше). После
включения TOTP вход в панель требует 6-значный код, а Bearer с паролем
администратора перестаёт работать — для автоматизации нужен отдельный
`ADMIN_API_TOKEN`.

1. На домашнем ПК сгенерировать секрет и `otpauth://` URI:

   ```powershell
   node tools\totp.mjs setup --account admin --issuer Kirpich
   ```

   Секрет показывается один раз. Добавьте его в приложение-аутентификатор
   вручную (или создайте QR из URI) и сохраните в менеджере паролей.
2. Добавить в локальный `deploy/server/kirpich.env` (файл в `.gitignore`):

   ```dotenv
   ADMIN_TOTP_SECRET=<base32-секрет>
   ADMIN_API_TOKEN=<отдельный длинный случайный токен, если нужны скрипты>
   ```

   Не используйте `ADMIN_KEY` в качестве `ADMIN_API_TOKEN`.
3. Скопировать на сервер `analytics/totp.mjs` рядом с `server.mjs`, обновить
   `/etc/kirpich-analytics/kirpich.env` (root:kirpich, 640) и перезапустить
   `kirpich-analytics`.
4. Проверить: `GET /api/session` должен вернуть
   `{"authenticated":false,"authRequired":true,"totpRequired":true}`; в форме
   входа появится поле «Код из приложения-аутентификатора».

Если устройство с кодом потеряно, удалите строку `ADMIN_TOTP_SECRET` из env и
перезапустите сервис (пароль снова станет единственным фактором), либо
замените секрет новым и заново привяжите аутентификатор. Для проверки кода без
раскрытия секрета в истории команд: `node tools\totp.mjs code --env-file deploy\server\kirpich.env`.

## Фактический результат 1.7.2 (02.01.2027, stamp `20270102-175322`)

- CI run `52931645215` и Release run `52931670122` — success; тег `v1.7.2`, commit `b4320b4`. Артефакты аттестованы (exe SHA-256 `26397d5f…7ae4`, zip `fb5710956…cc4c`); CI-собранный `.exe` прошёл самопроверку.
- На сервер установлены `server.mjs`, `dashboard.html`, `totp.mjs`, обновлены пять файлов игры; сервис перезапущен. `/play/` отдаёт «версия 1.7.2», `/api/health` — `{"ok":true}`.
- В `/etc/kirpich-analytics/kirpich.env` добавлен `ADMIN_TOTP_SECRET`; после перезапуска `/api/session` возвращает `totpRequired:true`. Проверено: вход с паролем и кодом TOTP — 200, `/api/stats` с сессией — 200, logout — 200, `Authorization: Bearer <ADMIN_KEY>` — 401.
- Файл подключения владельца `deploy/server/kirpich-mfa-enroll.txt` создан локально и добавлен в `.gitignore`; в git и отчётах секрета нет. Для скриптов при необходимости задайте отдельный `ADMIN_API_TOKEN`.
- `tests/site-live.mjs` — 15/15; локальный набор — 15/15 (включая `tests/mfa.mjs`). Модель угроз — [THREAT_MODEL.md](../../THREAT_MODEL.md), актуальный чек-лист — [final-checklist-1.7.2.md](../../audit/kirpich/final-checklist-1.7.2.md).
