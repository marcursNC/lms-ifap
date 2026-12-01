import { test, expect } from '@playwright/test'

test('la page publique de connexion est accessible et complète', async ({ page }) => {
  const response = await page.goto('/login')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()
  await expect(page.getByLabel('E-mail professionnel')).toBeVisible()
  await expect(page.getByLabel('Mot de passe')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Créer mon compte' })).toBeVisible()
})

test('la page de connexion ne redirige pas vers un domaine externe via next', async ({ page }) => {
  const response = await page.goto('/login?next=https%3A%2F%2Fexample.org%2F')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()
  await expect(page).toHaveURL(/\/login\?next=/)
})
