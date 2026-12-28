import {
  test, expect, type Page, type APIRequestContext
} from '@playwright/test';

const fullName = process.env.STUDENT_NAME?.trim() || '';
const group = process.env.STUDENT_GROUP?.trim() || '';

async function prepareCart(request: APIRequestContext, reset = false) {
  const response = await request.post('/api/v1/auth/login', {
    data: {
      username: fullName,
      group: group
    }
  });

  expect(response.ok()).toBeTruthy();

  const user = await response.json();

  const headers = {
    Authorization: `Bearer ${user.access_token}`
  };

  if (reset) {
    // Только для своего учебного пространства после сохранения результатов.
    const result = await request.post('/api/v1/workspace/reset', {
      headers, data: { confirm: true }
    });
    expect(result.ok(), 'Сброс пространства: HTTP ' + result.status()).toBe(true);
    const history = await request.get('/api/v1/orders', { headers });
    expect(history.ok()).toBe(true);
    expect((await history.json()).length).toBe(0);
  } else {
    const response = await request.get('/api/v1/cart', { headers });
    expect(response.ok()).toBe(true);
    const cart = await response.json();
    for (const item of cart.items) {
      const removal = await request.delete(
        '/api/v1/cart/items/' + encodeURIComponent(item.product_id), { headers }
      );
      expect(removal.ok()).toBe(true);
    }
  }

  const check = await request.get('/api/v1/cart', {
    headers
  });

  expect(check.ok()).toBeTruthy();

  const updatedCart = await check.json();

  console.log('Позиций в корзине:', updatedCart.items.length);

  expect(updatedCart.items).toHaveLength(0);
}

test.beforeEach(async ({ request }, testInfo) => {
  if (!fullName || !group) throw new Error('Задайте STUDENT_NAME и STUDENT_GROUP');
  const id = testInfo.title.slice(0, 3);
  const allowReset = process.env.RESET_WORKSPACE === 'yes';
  if (allowReset && ['T01', 'T06'].includes(id)) {
    await test.step('Восстановление учебного пространства', async () => {
      await prepareCart(request, true);
    });
  } else if (/^T0[3-6]/.test(id)) {
    await test.step('Подготовка корзины', async () => {
      await prepareCart(request);
    });
  }
});

test.afterEach(async ({ request, page }, testInfo) => {
  if (fullName && group && /^T0[3456]/.test(testInfo.title)) {

    if (testInfo.status !== testInfo.expectedStatus &&
        !page.isClosed()) {
      await testInfo.attach('Состояние корзины', {
        body: await page.screenshot(),
        contentType: 'image/png'
      });
    }

    await test.step('Очистка корзины через API', async () => {
      await prepareCart(request);
    });
  }
});

async function login(page: Page) {
  await page.goto('/');

  await page.getByLabel('ФИО').fill(fullName);
  await page.getByLabel('Группа').fill(group);

  await page.getByRole('button', {
    name: 'Войти в магазин'
  }).click();
}

test('T01 - Вход и выход из магазина', async ({ page }) => {

  await test.step('Вход в магазин', async () => {
    await login(page);
  });

  await test.step('Проверка данных пользователя', async () => {
    await expect(
      page.getByText(fullName, { exact: true })
    ).toBeVisible();

    await expect(
      page.getByText(group, { exact: true })
    ).toBeVisible();
  });

  await test.step('Выход из магазина', async () => {
    await page.getByRole('button', {
      name: 'Выйти'
    }).click();
  });

  await test.step('Проверка формы входа', async () => {
    await expect(page.getByLabel('ФИО')).toBeVisible();
    await expect(page.getByLabel('Группа')).toBeVisible();

    await expect(
      page.getByRole('button', { name: 'Войти в магазин' })
    ).toBeVisible();
  });

});

async function searchProducts(page: Page, query: string) {
  const search = page.getByPlaceholder('Найти товар');

  const pending = page.waitForResponse(res => {
    const url = new URL(res.url());
    return url.pathname === '/api/v1/products' &&
      url.searchParams.get('search') === query && res.request().method() === 'GET';
  });
  await search.fill(query);

  await page.getByRole('button', {
    name: 'Найти',
    exact: true
  }).click();

  const cards = page.getByTestId(/^product-p\d+$/);
  const empty = page.getByText('Ничего не найдено', {
    exact: true
  });

  const response = await pending;
  expect(response.ok()).toBe(true);
  const products = await response.json();
  expect(Array.isArray(products)).toBe(true);
  if (products.length === 0) await expect(empty).toBeVisible();
  await expect(cards).toHaveCount(products.length);

  const ids = await cards.evaluateAll(elements =>
    elements.map(element =>
      element.getAttribute('data-testid')!
        .replace('product-', '')
    )
  );

  console.log(`Запрос: ${query}`);
  console.log(`Количество карточек: ${ids.length}`);
  console.log(`Идентификаторы: ${JSON.stringify(ids)}`);

  const apiIds = products.map((p: { id: string }) => p.id).sort();
  expect.soft(ids.slice().sort()).toEqual(apiIds);
  return ids.sort();
}

test('T02 - Поиск товара в разных регистрах', async ({ page }) => {

  await login(page);

  await test.step('Проверка исходного каталога', async () => {
    await expect(
      page.getByTestId('product-p01')
    ).toContainText('Блокнот');
  });

  const first = await test.step(
    'Поиск по запросу Блокнот',
    async () => {
      return await searchProducts(page, 'Блокнот');
    }
  );

  await test.step('Возврат к исходному каталогу', async () => {
    await page.goto('/');

    await expect(
      page.getByTestId('product-p01')
    ).toBeVisible();

    await expect(
      page.getByTestId(/^product-p\d+$/)
    ).toHaveCount(10);
  });

  const second = await test.step(
    'Поиск по запросу БЛОКНОТ',
    async () => {
      return await searchProducts(page, 'БЛОКНОТ');
    }
  );

  await test.step('Сравнение результатов поиска', async () => {
    expect.soft(first.length).toBe(second.length);
    expect.soft(first).toEqual(second);

    expect.soft(first).toEqual(['p01']);
    expect.soft(second).toEqual(['p01']);
  });

});

async function addNotebook(page: Page, quantity: number) {
  await page.goto('/');

  await page.getByTestId('product-p01')
    .getByText('Блокнот', { exact: true })
    .click();

  await page.getByLabel('Количество')
    .fill(String(quantity));

  await page.getByRole('button', {
    name: 'Добавить в корзину'
  }).click();

  await expect(
    page.getByText('Блокнот — добавлено в корзину')
  ).toBeVisible();
}

async function openCart(page: Page) {
  await page.getByRole('link', {
    name: 'Корзина',
    exact: true
  }).click();
}

test('T03 - Повторное добавление блокнота', async ({ page }) => {

  await login(page);

  await test.step('Проверка пустой корзины', async () => {
    await openCart(page);

    await expect(
      page.getByText('В корзине пока пусто')
    ).toBeVisible();
  });

  await test.step('Добавление одного блокнота', async () => {
    await addNotebook(page, 1);
    await openCart(page);

    await expect(
      page.getByLabel('Количество: Блокнот')
    ).toHaveValue('1');
  });

  await test.step('Добавление ещё двух блокнотов', async () => {
    await addNotebook(page, 2);
    await openCart(page);

    await expect(
      page.getByLabel('Количество: Блокнот')
    ).toBeVisible();
  });

  await test.step('Проверка содержимого корзины', async () => {
    await page.reload();
    await expect(page.getByLabel('Количество: Блокнот')).toBeVisible();
    const rows = page.getByLabel(/^Количество:/);
    const quantity = page.getByLabel('Количество: Блокнот');

    console.log('Количество строк:', await rows.count());
    console.log('Количество блокнотов:',
      await quantity.inputValue());

    await expect.soft(rows).toHaveCount(1);
    await expect.soft(quantity).toHaveValue('3');
  });

});

test('T04 - Нулевое количество товара в корзине',
  async ({ page, request }) => {

  const loginResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/auth/login') &&
    response.request().method() === 'POST'
  );

  await login(page);

  const auth = await (await loginResponse).json();

  const headers = {
    Authorization: `Bearer ${auth.access_token}`
  };

  async function getOrders() {
    const response = await request.get('/api/v1/orders', {
      headers
    });

    expect(response.ok()).toBeTruthy();

    const orders = await response.json();
    expect(Array.isArray(orders)).toBe(true);

    return orders.map((order: { id: string }) => order.id).sort();
  }

  await test.step('Добавление блокнота', async () => {
    await addNotebook(page, 1);
    await openCart(page);

    await expect(
      page.getByLabel('Количество: Блокнот')
    ).toHaveValue('1');
  });

  const ordersBefore = await getOrders();

  const quantity = page.getByLabel('Количество: Блокнот');

  let patchCount = 0;

  page.on('request', req => {
    if (req.method() === 'PATCH' &&
        req.url().includes('/cart/items/')) {
      patchCount++;
    }
  });

  await test.step('Ввод нулевого количества', async () => {
    await page.getByLabel('Адрес доставки')
      .fill('улица Пушкина, дом Колотушкина, квартира 5');

    await quantity.fill('0');

    await page.getByRole('button', {
      name: 'Обновить',
      exact: true
    }).click();
  });

  await test.step('Проверка ограничения формы', async () => {
    const invalid = await quantity.evaluate(
      (input: HTMLInputElement) => input.validity.rangeUnderflow
    );

    console.log('Значение меньше допустимого:', invalid);

    expect.soft(invalid).toBe(true);
  });

  await test.step('Проверка сохранённой корзины', async () => {
    await page.reload();

    await expect(quantity).toHaveValue('1');

    await expect(
      page.getByLabel(/^Количество:/)
    ).toHaveCount(1);

    console.log('Сохранённое количество:',
      await quantity.inputValue());

    console.log('Количество PATCH-запросов:', patchCount);

    expect.soft(patchCount).toBe(1);
  });

  await test.step('Проверка отсутствия нового заказа', async () => {
    const ordersAfter = await getOrders();

    console.log('Заказов до:', ordersBefore.length);
    console.log('Заказов после:', ordersAfter.length);

    expect(ordersAfter).toEqual(ordersBefore);
  });

});

const address = 'улица Пушкина, дом Колотушкина, квартира 5.';

async function addPen(page: Page) {
  await page.goto('/');

  await page.getByTestId('product-p07')
    .getByText('Ручка', { exact: true })
    .click();

  await page.getByLabel('Количество').fill('1');

  await page.getByRole('button', {
    name: 'Добавить в корзину'
  }).click();

  await expect(
    page.getByText('Ручка — добавлено в корзину')
  ).toBeVisible();
}

async function createOrder(page: Page, destination = address) {
  await test.step('Добавление товаров', async () => {
    await addNotebook(page, 3);
    await addPen(page);
    await openCart(page);

    await expect(
      page.getByLabel('Количество: Блокнот')
    ).toHaveValue('3');

    await expect(
      page.getByLabel('Количество: Ручка')
    ).toHaveValue('1');

    await expect(
      page.getByLabel(/^Количество:/)
    ).toHaveCount(2);
  });

  await test.step('Заполнение данных заказа', async () => {
    await page.getByLabel('Имя получателя').fill(fullName);
    await page.getByLabel('Адрес доставки').fill(destination);

    await expect(
      page.getByPlaceholder('Введите промокод')
    ).toHaveValue('');

    await expect(
      page.getByText('670,00 ₽', { exact: true })
    ).toBeVisible();
  });

  const response = page.waitForResponse(res =>
    res.url().endsWith('/api/v1/orders') &&
    res.request().method() === 'POST'
  );

  await page.getByRole('button', {
    name: 'Оформить заказ'
  }).click();

  const result = await response;

  expect(result.status()).toBe(201);

  const order = await result.json();

  console.log('Создан заказ:', order.id);

  await expect(
    page.getByRole('heading', {
      name: `Заказ № ${order.id.slice(0, 8)}`
    })
  ).toBeVisible();

  return order;
}

test('T05 - Покупка трёх блокнотов и ручки без промокода',
  async ({ page }) => {

  await login(page);

  const order = await createOrder(page);

  await test.step('Проверка состава заказа', async () => {
    expect.soft(order.items).toHaveLength(2);

    const notebook = order.items.find(
      (item: { product_id: string }) =>
        item.product_id === 'p01'
    );

    const pen = order.items.find(
      (item: { product_id: string }) =>
        item.product_id === 'p07'
    );

    console.log('Количество блокнотов:', notebook?.quantity);
    console.log('Количество ручек:', pen?.quantity);

    expect.soft(notebook).toMatchObject({
      name: 'Блокнот',
      price: 9000,
      quantity: 3,
      line_total: 27000
    });

    expect.soft(pen).toMatchObject({
      name: 'Ручка',
      price: 10000,
      quantity: 1,
      line_total: 10000
    });
  });

  await test.step('Проверка стоимости заказа', async () => {
    console.log('Стоимость товаров:', order.subtotal);
    console.log('Скидка:', order.discount);
    console.log('Доставка:', order.delivery);
    console.log('Итого:', order.total);

    expect.soft(order.subtotal).toBe(37000);
    expect.soft(order.discount).toBe(0);
    expect.soft(order.delivery).toBe(30000);
    expect.soft(order.total).toBe(67000);

    expect.soft(order.recipient === fullName, 'Получатель совпадает').toBe(true);
    expect.soft(order.address).toBe(address);
  });

  await test.step('Проверка отображения заказа', async () => {
    await expect.soft(
      page.getByText('3 шт. × 90,00 ₽', { exact: true })
    ).toBeVisible();

    await expect.soft(
      page.getByText('1 шт. × 100,00 ₽', { exact: true })
    ).toBeVisible();

    await expect.soft(
      page.getByText('670,00 ₽', { exact: true })
    ).toBeVisible();
  });

  await test.info().attach('Оформленный заказ', {
    body: await page.screenshot({ fullPage: true }), contentType: 'image/png'
  });
  await test.step('Проверка очистки корзины', async () => {
    await openCart(page);

    await expect(
      page.getByText('В корзине пока пусто')
    ).toBeVisible();
  });

});

test('T06 - Проверка цен заказа после повторного входа',
  async ({ page }) => {

  await login(page);
  const marker = 'Учебный адрес, дом 5, заявка ' + Date.now();
  const order = await test.step(
    'Создание независимого заказа',
    async () => {
      return await createOrder(page, marker);
    }
  );

  expect(order.address === marker, 'Метка нового заказа в POST').toBe(true);
  const orderId = order.id;
  const shortId = orderId.slice(0, 8);

  await test.step('Выход из магазина', async () => {
    await page.getByRole('button', {
      name: 'Выйти'
    }).click();

    await expect(
      page.getByLabel('ФИО')
    ).toBeVisible();
  });

  await test.step('Повторный вход', async () => {
    await login(page);

    await expect(
      page.getByText(fullName, { exact: true })
    ).toBeVisible();
  });

  await test.step('Поиск заказа в истории', async () => {
    await page.getByRole('link', {
      name: 'Мои заказы'
    }).click();

    await expect(
      page.getByText(`№ ${shortId}`, { exact: true })
    ).toBeVisible();
  });

  const savedOrder = await test.step(
    'Открытие ранее созданного заказа',
    async () => {

      const response = page.waitForResponse(res =>
        res.url().endsWith(`/api/v1/orders/${orderId}`) &&
        res.request().method() === 'GET'
      );

      await page.getByText(`№ ${shortId}`, {
        exact: true
      }).click();

      const result = await response;

      expect(result.status()).toBe(200);

      return await result.json();
    }
  );

  await test.step('Проверка сохранности заказа', async () => {
    console.log('Исходный ID:', orderId);
    console.log('Полученный ID:', savedOrder.id);

    expect.soft(savedOrder.address === marker, 'Метка заказа после входа').toBe(true);
    expect.soft(savedOrder.created_at).toBe(order.created_at);
    expect.soft(savedOrder.id).toBe(orderId);
    expect.soft(savedOrder.items).toHaveLength(2);
    expect.soft(savedOrder.items).toEqual(order.items);
    expect.soft(savedOrder.total).toBe(order.total);
  });

  await test.step('Проверка цен товарных позиций', async () => {
    const notebook = savedOrder.items.find(
      (item: { product_id: string }) =>
        item.product_id === 'p01'
    );

    const pen = savedOrder.items.find(
      (item: { product_id: string }) =>
        item.product_id === 'p07'
    );

    console.log('Цена блокнота:', notebook?.price);
    console.log('Цена ручки:', pen?.price);
    console.log('Итого:', savedOrder.total);

    expect.soft(notebook?.price).toBe(9000);
    expect.soft(pen?.price).toBe(10000);

    expect.soft(notebook?.line_total).toBe(27000);
    expect.soft(pen?.line_total).toBe(10000);

    expect.soft(savedOrder.total).toBe(67000);

    await expect.soft(
      page.getByText(/шт\.\s*×\s*90,00\s*₽/)
    ).toBeVisible();

    await expect.soft(
      page.getByText(/шт\.\s*×\s*100,00\s*₽/)
    ).toBeVisible();

    await expect.soft(
      page.getByText('670,00 ₽', { exact: true })
    ).toBeVisible();
  });

});