# Locators

| Prefer | Over | Why |
|---|---|---|
| `page.getByRole('button', { name: 'Save' })` | `page.locator('.btn-primary')` | survives restyling; checks the accessible name |
| `page.getByLabel('Customer')` | `page.locator('#customer')` | ties the test to the label a user reads |
| `page.getByTestId('invoice-total')` | `page.locator('div > span:nth-child(2)')` | position changes with layout |
