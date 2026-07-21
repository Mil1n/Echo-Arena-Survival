<div align="center">

  <img src="public/og.png" alt="ЭХО-АРЕНА — переживи своё прошлое" width="100%" />

  <h1>⚡ ЭХО-АРЕНА</h1>

  <p>
    <strong>Переживи своё прошлое.</strong><br />
    Динамичная 60-секундная survival-арена, где твои прошлые действия становятся союзниками.
  </p>

  <p>
    <img src="https://img.shields.io/badge/СТАТУС-PLAYABLE-38f2d0?style=for-the-badge" alt="Статус: playable" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=111827" alt="React 19" />
    <img src="https://img.shields.io/badge/PixiJS-8-e91e63?style=for-the-badge" alt="PixiJS 8" />
    <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
    <img src="https://img.shields.io/badge/PWA-READY-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white" alt="PWA ready" />
  </p>

  <h3>
    <a href="https://echo-arena-survival.www-egmont-ru.chatgpt.site/">🎮 ИГРАТЬ В ОНЛАЙН-ДЕМО</a>
  </h3>

  <sub>Демо опубликовано в OpenAI Sites и может запросить вход через ChatGPT.</sub>

</div>

---

## 🌀 Один игрок. Четыре эха. Шестьдесят секунд.

**ЭХО-АРЕНА** — короткая браузерная survival-игра с одной центральной идеей: каждые **6 секунд** арена создаёт эхо твоих последних действий.

Эхо повторяет маршрут и импульсы, наносит урон и превращает хаотичное уклонение в тактическое планирование. Двигайся так, чтобы через несколько секунд твоя прошлая версия оказалась именно там, где она будет нужнее всего.

> 💡 **Главная механика:** ты одновременно играешь в настоящем и проектируешь действия своей будущей команды.

## ✨ Что уже внутри

| | Возможность | Как это ощущается |
|---|---|---|
| 🔁 | **Шестисекундные эхо-петли** | До четырёх копий повторяют движение и атаки игрока |
| ⏱️ | **60-секундный раунд** | Давление постоянно растёт, передышек почти нет |
| 👾 | **Несколько типов угроз** | Преследователи, рывковые враги, снаряды и опасные зоны |
| 👑 | **Финальный мини-босс** | Последние секунды превращаются в кульминацию забега |
| 💥 | **Сочный combat feedback** | Комбо, частицы, следы, hit-stop, haptics и отключаемый screen shake |
| 🧬 | **Ежедневный seed** | Одинаковая арена для честного сравнения результатов |
| 🔗 | **Challenge-ссылки** | Можно поделиться seed и целевым счётом с другом |
| 🏆 | **Локальная прогрессия** | Рекорд, сохраняемые настройки и первая косметическая награда |
| 📱 | **Desktop + mobile** | Keyboard, mouse, touch, портретный и широкий layout |
| ♿ | **Настройки доступности** | Контрастность, интенсивность вспышек, вибрация и тряска экрана |
| 📦 | **PWA и offline shell** | Игру можно установить и повторно запускать даже при нестабильной сети |

## 🧠 Как работает эхо

1. 🏃 Ты двигаешься по арене и используешь импульс.
2. 📼 Игра записывает последние 6 секунд маршрута и атак.
3. 👻 Появляется эхо, которое воспроизводит эту запись.
4. ⚔️ Новые эха накладываются друг на друга и создают всё более мощные комбо.

Хороший маршрут спасает тебя **сейчас**. Отличный маршрут спасает тебя ещё раз **через шесть секунд**.

## 🎮 Управление

| Действие | Клавиатура | Мышь / Touch |
|---|---|---|
| Движение | `WASD` или стрелки | Drag по арене |
| Импульс | `Space` | Клик по арене или кнопка **«Импульс»** |
| Быстрый реванш | `R`, `Enter` или `Space` | Кнопка **«Реванш»** |

## 🚀 Быстрый старт

Понадобятся **Node.js 22.13+** и **pnpm**.

```bash
git clone https://github.com/Mil1n/Echo-Arena-Survival.git
cd Echo-Arena-Survival
pnpm install
pnpm dev
```

После запуска открой адрес, указанный в терминале.

### 🧪 Проверка production-сборки

```bash
pnpm build
pnpm lint
node --test tests/rendered-html.test.mjs
```

## 🛠️ Технологии

| Слой | Технологии |
|---|---|
| 🖥️ Интерфейс | React 19, TypeScript, CSS |
| 🎨 Рендер игры | PixiJS 8, WebGL |
| ⚙️ Сборка | vinext, Vite 8 |
| 🔊 Отклик | WebAudio, Vibration API |
| 📲 Приложение | Web App Manifest, Service Worker |
| ☁️ Runtime | Cloudflare Workers / OpenAI Sites |
| ✅ Качество | ESLint, Node Test Runner, production render tests |

## 🗂️ Структура проекта

```text
app/
├── components/
│   └── EchoArenaGame.tsx   # PixiJS-симуляция, рендер и управление
├── globals.css             # UI-система и responsive layout
├── layout.tsx              # Метаданные, PWA и social preview
└── page.tsx                # Экраны, HUD, настройки и прогресс

public/
├── icon-192.png
├── icon-512.png
├── manifest.webmanifest
├── og.png                  # Обложка проекта
└── sw.js                   # Offline shell

tests/
└── rendered-html.test.mjs  # Smoke-тесты production-рендера

worker/
└── index.ts                # Cloudflare Worker entry point
```

## 🏗️ Границы текущего MVP

Рекорды, настройки и косметическая прогрессия пока хранятся локально. Challenge URL воспроизводит seed и целевой результат, но клиентский счёт ещё не считается доверенным серверным результатом.

## 🛣️ Roadmap

- [x] Играбельный vertical slice
- [x] Эхо-запись движения и атак
- [x] Mobile layout и touch-управление
- [x] PWA, offline shell и social card
- [x] Daily seed и challenge-ссылки
- [ ] Версионированный input log и полноценные реплеи
- [ ] Серверная повторная симуляция результата
- [ ] Подписанные challenge ID
- [ ] Асинхронные эхо-дуэли
- [ ] Расширенная мета-прогрессия и коллекция следов

---

<div align="center">

  <strong>⚡ Двигайся сейчас. Сражайся вместе с собой через шесть секунд.</strong>

  <br />

  <sub>Сделано с React, PixiJS и любовью к коротким сессиям «ещё один раунд».</sub>

</div>
