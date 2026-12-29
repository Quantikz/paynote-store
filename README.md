# Paynote

Point of sale for supermarkets and shops, live at https://www.paynote.site. React and Vite, installable, works with no internet.

- `frontend/src/core.js`: every shop rule (totals, VAT, payments, credit, refunds, cash-up, permissions) as pure functions
- `frontend/src/store.js`: storage in the browser (IndexedDB) and PIN hashing
- `frontend/src/Till.jsx`, `Office.jsx`, `Receipt.jsx`, `Display.jsx`: the screens

```
cd frontend
npm install
npm test
npm run dev
```

## Good to know

- The shop book is saved on one device. There is no server and no sync between devices yet. Use Settings to download a backup.
- PINs stop staff from using each other's access on a shared till. They do not protect against someone who controls the device.
- Transfers and card payments are confirmed by the cashier. No bank or card terminal is connected.

Sample produce photos come from the Grocery Store Dataset, copyright (c) 2019 Marcus Klasson, MIT licence (`frontend/public/products/LICENSE.txt`).
