import { test, expect } from '@playwright/test'

test('la page publique de connexion est accessible et complète', async ({ page }) => {
  const response = await page.goto('/login')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()

  const email = page.getByLabel('E-mail professionnel')
  const password = page.getByLabel('Mot de passe')
  await expect(email).toBeVisible()
  await expect(password).toBeVisible()
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Créer mon compte' })).toBeVisible()

  await expect(email).toHaveAttribute('type', 'email')
  await expect(password).toHaveAttribute('type', 'password')
  await expect(email).toHaveAttribute('required', '')
  await expect(password).toHaveAttribute('required', '')
})

test('un paramètre next externe ne provoque pas de navigation avant authentification', async ({ page }) => {
  const response = await page.goto('/login?next=https%3A%2F%2Fexample.org%2F')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()
  await expect(page).toHaveURL(/\/login\?next=/)
})


test('le portail employeur conserve son URL et affiche la connexion', async ({ page }) => {
  const response = await page.goto('/espace/collectivite-demo/login')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()
  await expect(page.getByLabel('E-mail professionnel')).toBeVisible()
  await expect(page).toHaveURL(/\/espace\/collectivite-demo\/login$/)
})

test('une redirection externe reste bloquée depuis un portail employeur', async ({ page }) => {
  const response = await page.goto('/espace/collectivite-demo/login?next=https%3A%2F%2Fexample.org%2F')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()
  await expect(page).toHaveURL(/\/espace\/collectivite-demo\/login\?next=/)
})
