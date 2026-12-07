# Production setup (not deployed)
1. Create a Firebase project, enable email/password Authentication, Firestore and Storage. Deploy the included rules after testing with the emulator. Set admin custom claims only from a trusted server.
2. Register a web app and authorize the GitHub Pages domain. Replace demo authentication only after real authentication is tested.
3. Upload owned product photos and create product records with active, name, pricePaise, stock and image URLs. Never trust prices or stock supplied by browsers.
4. Activate a Razorpay merchant account. A trusted backend must create payment orders, verify signatures and webhooks, and reserve/release inventory transactionally with idempotency. Never put secret keys in this repository.
5. Connect Shiprocket from the backend after merchant activation. Store shipment identifiers and verified status updates in customer-owned order records.
6. Keep checkout disabled until payment, inventory, order ownership, refunds, delivery and security tests pass.
