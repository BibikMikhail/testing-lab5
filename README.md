# Лабораторная работа № 6. Вариант 1

Бибик Михаил Андреевич · БАС2302

[Отдельный отчёт по работе](./report.pdf)

## Запуски GitHub Actions

| Этап | Коммит | GitHub Actions | Прошли | Упали | Пропущены |
| --- | --- | --- | ---: | ---: | ---: |
| А. Исходный запуск | `98b066b` | [Открыть](https://github.com/BibikMikhail/testing-lab5/actions/runs/52329882593) | 3 | 3 | 0 |
| Б. Учебная ошибка | `5f306bd` | [Открыть](https://github.com/BibikMikhail/testing-lab5/actions/runs/52330602084) | 2 | 4 | 0 |
| В. Исправление | `8bfe5c2` | [Открыть](https://github.com/BibikMikhail/testing-lab5/actions/runs/52331898720) | 3 | 3 | 0 |

На этапе Б для T04 изменили ожидаемое число PATCH-запросов с 0 на 1. Браузер заблокировал отправку нулевого количества, поэтому счётчик остался равен 0. На этапе В команда `git revert --no-edit HEAD` вернула исходное ожидание, и T04 снова прошёл.

В А и В упали только T02, T03 и T05. Во всех трёх запусках и локально поиск «Блокнот» вернул `["p01"]`, а «БЛОКНОТ» — `[]`.

## Локальный запуск в PowerShell

В корне проекта установите зависимости и Chromium. Проверенная среда — Node.js 26.15.1, npm 11.21.3, Playwright 1.66.1.

```powershell
npm.cmd ci
npx.cmd playwright install chromium
npx.cmd playwright test --project=chromium --list
```

Используйте своё учебное пространство на [стенде МТУСИ](https://testing.mtuci.tech). **Сохраните предыдущие результаты**. Тесты очищают корзину и создают заказы. Для полного повтора CI требуется согласие на сброс пространства перед T01 и T06, включая удаление прежних заказов. Не запускайте тесты одновременно с CI.

```powershell
$env:STUDENT_NAME = Read-Host "ФИО"
$env:STUDENT_GROUP = Read-Host "Группа"
$env:RESET_WORKSPACE = Read-Host "Для сброса введите yes, иначе нажмите Enter"
npx.cmd playwright test --project=chromium --headed
npx.cmd playwright show-report
```

Локальные результаты находятся в `playwright-report/`, `junit.xml` и `test-results/`. Не публикуйте их, поскольку трассировки могут содержать данные сессии.

## Автоматический запуск

[Workflow](.github/workflows/playwright.yml) запускается при push в `main`. Оба задания используют образ `mcr.microsoft.com/playwright:v1.66.1-noble`.

1. `collect` устанавливает зависимости, выводит версии инструментов, формирует список Chromium и проверяет наличие T01–T06. Файл `tests-list.txt` доступен в Summary → Artifacts → tests-list.
2. После успешного сбора `e2e` получает `STUDENT_NAME` и `STUDENT_GROUP` из Repository secrets, включает `RESET_WORKSPACE` и запускает шесть тестов одним рабочим процессом. Результаты доступны в Actions → Playwright → запуск → e2e → шаг запуска Playwright. При падении проверки команда возвращает код 1.
