import { CATEGORY_LABEL, type Category } from '@safesos/shared'
import { expect, test, type Page } from '@playwright/test'

const asCitizen = async (page: Page) => { await page.goto('/signin'); await page.getByRole('button', { name: /^Citizen/ }).click(); await expect(page).toHaveURL(/\/app$/) }
const asAdmin = async (page: Page) => {
  await page.goto('/admin/signin')
  await page.getByLabel('Admin ID').fill('admin@safesos.test'); await page.getByLabel('Password').fill(process.env.E2E_ADMIN_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: /Everything in one place/ })).toBeVisible()
}
// The voice panel repeats the coordinates, so read the ones under the form's map.
const formPlace = (page: Page) => page.locator('form p').filter({ hasText: '19.0601, 72.8478', hasNotText: 'GPS confirmed' })
const sendSos = async (page: Page, category: Category, text: string) => {
  await page.getByRole('radio', { name: CATEGORY_LABEL[category], exact: true }).check({ force: true })
  await page.getByLabel('Tell responders more').fill(text)
  await expect(formPlace(page)).toBeVisible()
  await page.locator('button[type=submit]').click()
  await expect(page).toHaveURL(/\/app\/reports\//)
}

test('only the administrator gets past the admin door', async ({ page }) => {
  await page.goto('/admin'); await expect(page).toHaveURL(/\/admin\/signin/)
  await page.goto('/signin')
  await expect(page.getByRole('button', { name: /^(Authority|Responder)/ })).toHaveCount(0)
  await asCitizen(page)
  for (const p of ['/admin', '/admin/people', '/command']) { await page.goto(p); await expect(page).toHaveURL(/\/app$/) }
})

test('an SOS goes from the citizen to an approved responder and is resolved', async ({ browser }) => {
  const citizen = await (await browser.newContext()).newPage(), admin = await (await browser.newContext()).newPage()
  await asCitizen(citizen); await citizen.goto('/app/sos')
  await sendSos(citizen, 'trapped', 'E2E: two people stuck on the first floor, water rising')
  await expect(citizen.getByRole('heading', { level: 1 })).toContainText(/assessed|review|triaged/i)

  await asAdmin(admin); await admin.goto('/command/approvals')
  const card = admin.getByRole('article').filter({ hasText: 'Alpha Boat Unit' }).first()
  await card.getByRole('button', { name: 'Review and approve' }).click()
  const box = admin.getByRole('dialog')
  await expect(box.getByLabel('Responder')).toContainText('Demo Responder A2')
  await box.getByLabel('Responder').selectOption({ label: await box.locator('option', { hasText: 'Demo Responder A2' }).innerText() })
  await box.getByLabel(/note|reason/i).last().fill('Closest boat crew')
  await box.getByRole('button', { name: 'Approve' }).click()
  await expect(box).toBeHidden()

  await expect(citizen.getByText('Who is coming')).toBeVisible()              // arrives live, without a reload
  await admin.goto('/responder')
  await expect(admin.getByText('E2E: two people stuck')).toBeVisible()
  for (const s of ['on the way', 'on site', 'resolved']) await admin.getByRole('button', { name: new RegExp(s, 'i') }).click()
  await expect(citizen.getByRole('heading', { level: 1 })).toContainText(/resolved/i)
})

test('an SOS written offline waits on the phone and is delivered later', async ({ page, context }) => {
  await asCitizen(page); await page.goto('/app/sos')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload(); await expect(formPlace(page)).toBeVisible()
  await page.goto('/app/reports'); await page.goto('/app/sos')
  await context.setOffline(true)
  await sendSos(page, 'medical', 'E2E offline: needs insulin')
  await expect(page.getByText('It is safe on this phone')).toBeVisible()
  await page.reload()                                                           // the app itself opens with no connection
  await expect(page.getByText('It is safe on this phone')).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByText('It is safe on this phone')).toBeHidden({ timeout: 30_000 })
  await expect(page.getByText(/SOS-[0-9A-F]{6}/).first()).toBeVisible()
})

test('the administrator turns a new account into a responder', async ({ browser }) => {
  const person = await (await browser.newContext()).newPage(), admin = await (await browser.newContext()).newPage()
  await person.goto('/signin?new=1')
  await person.getByLabel('Full name').fill('Asha Test'); await person.getByLabel('Email').fill('asha@example.test'); await person.getByLabel('Password').fill('a long test password')
  await person.locator('form button[type=submit]').click(); await expect(person).toHaveURL(/\/app$/)
  await person.goto('/responder'); await expect(person).toHaveURL(/\/app$/)

  await asAdmin(admin); await admin.getByRole('link', { name: /People and access/ }).click()
  await admin.getByRole('button', { name: 'Change access for Asha Test' }).click()
  const box = admin.getByRole('dialog')
  await box.getByLabel('Responder record').selectOption('new'); await box.getByLabel('Job').fill('Paramedic'); await box.getByLabel('Team').selectOption({ label: 'Bravo Medical' })
  await box.getByRole('button', { name: 'Save' }).click(); await expect(box).toBeHidden()
  await expect(admin.getByRole('listitem').filter({ hasText: 'asha@example.test' })).toContainText('Bravo Medical')

  await person.goto('/responder'); await person.reload()
  await expect(person.getByText('Bravo Medical, Paramedic')).toBeVisible()
  await expect(person.getByRole('heading', { level: 1 })).toContainText('off duty')
})

test('main screens fit a phone', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage()
  await asAdmin(page)
  for (const p of ['/admin', '/admin/people', '/app', '/app/sos', '/command', '/command/approvals', '/command/broadcast', '/command/agents', '/command/data', '/responder']) {
    await page.goto(p); await page.waitForTimeout(700)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0)
  }
})

test('the hosted site draws its maps under the security policy', async ({ page }) => {
  const blocked: string[] = []
  page.on('console', (m) => { if (/Content Security Policy|violates/i.test(m.text())) blocked.push(m.text()) })
  const first = await page.goto('/signin')
  expect(first!.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  await asCitizen(page); await page.goto('/app/evacuate')
  await expect(page.locator('.leaflet-container').first()).toBeVisible()
  await page.waitForTimeout(4000)
  expect(blocked).toEqual([])
  expect((await page.request.get('/api/v1/nothing-here')).headers()['content-type']).toContain('json')
  expect((await page.request.get('/missing.js')).status()).not.toBe(200)
})
