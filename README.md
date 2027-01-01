# Paynote

Point of sale for supermarkets and shops, live at https://www.paynote.site. React and Vite, installable, works with no internet.

- `frontend/src/core.js`: every shop rule (totals, VAT, payments, credit, refunds, cash-up, permissions). The till and the server both run this one file.
- `frontend/src/store.js`: the device's own copy, the queue of unsent changes, sync, PIN hashing
- `frontend/src/Till.jsx`, `Office.jsx`, `Receipt.jsx`, `Edit.jsx`, `Display.jsx`: the screens. `Shop.jsx`: the page customers order from
- `server/src/app.js`: accounts, devices and the API. `server/src/sync.js`: applies changes and sends out new ones
- `server/migrations`: the PostgreSQL tables, plus `sale_lines` and `sale_payments` views for reports

To put it on a server, see [DEPLOY.md](DEPLOY.md).

## How sync works

Each action is one operation with its own id. A till applies it at once and queues it. The server locks the shop, checks the operation with the same rules, saves it and gives each changed record a new revision number. Tills ask for everything after the last revision they saw. Sending an operation twice does nothing the second time. A sale made offline is always kept as it happened, even if prices or stock changed meanwhile.

With no server, the app still works on its own on one device.

## Editing a receipt

Only an owner can edit a finished receipt: goods, prices, discount, customer and how it was paid. Stock, the customer's debt and the cash drawer move by the difference. If that drawer was already counted, its expected cash is corrected too. The receipt keeps what it said before, who edited it, when and why. A refunded receipt cannot be edited.

## Customer link

An owner turns on a link such as `paynote.site/musa-stores` in Settings. Customers fill a basket, send it with a name and phone number, and get a 4-character code and QR. Staff see it under Orders, pack it, and open it on the till by scanning or typing the code. The public page gets names, photos, prices and sold-out status only. The server prices each order itself. An order does not reserve stock, and the till's price at payment is the final one. Open orders lapse after 7 days and closed ones are erased after 30.

## Work on it

```
cd frontend && npm install && npm test && npm run dev
cd server && npm install && DATABASE_URL=postgres://... npm start
cd server && TEST_DATABASE_URL=postgres://.../paynote_test npm test     # wipes that database
```

## Good to know

- PINs stop staff from using each other's access on a shared till. A signed-in device holds the shop's data and scrambled PINs, so remove lost devices in Settings.
- A forgotten password is reset by an email link sent through Resend: it works once, for 30 minutes. A forgotten owner PIN is replaced with the account password. The owner confirms their email with a 6-digit code typed on the till. Reset links only go to confirmed addresses, so a mistyped address cannot be used to take over a shop.
- Transfers and card payments are confirmed by the cashier. No bank or card terminal is connected.
- Run one copy of the server. Login limits are counted in its memory.

Sample produce photos come from the Grocery Store Dataset, copyright (c) 2019 Marcus Klasson, MIT licence (`frontend/public/products/LICENSE.txt`).
