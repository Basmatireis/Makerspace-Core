Core records what was paid. It does not handle the money itself: the cash goes into the cash box, and the card terminal confirms card payments. You write down what happened.

## Taking a payment

Open the order and press **Next** until you are at **Method**. Choose how the customer pays and press **Next** again:

- **Cash.** If you type what the customer handed over, Core shows the change.
- **Card.** Enter the terminal or provider and the reference from the terminal slip. Each reference can be used once.
- **Invoice.** No payment now; see _Invoices through wiRef_.
- **Pay later.** The order is finalized and stays open. You see this only on a draft.

**Pay only a part** records less than the total. The rest stays open and you can record it later, also with the other method: that is how one customer pays with cash and card together. The time is now; use **Paid earlier** if the payment happened before.

You need permission to record payments and to read them. Without it the order page offers only **Pay later**.

## Receipts

Once an order has received money, **Print receipt** appears on the order page, as the last step or, while a part is still open, at the top. It opens a receipt you can print or save for the customer. If an order has several payments, you can print the receipt of a single payment from the payment's page.

## The Payments page

**Payments** lists every payment. The **Cashbook** tab shows each payment with its method, the order and the customer, and the takings per method for the period you pick. The **Cash register** tab appears if you may see cash movements; counting and moving cash is covered elsewhere.

## Refund or correct

A payment is never edited or deleted. If money went back to the customer, or an entry was a mistake, open the payment and choose **Refund or correct**. You pick what happened:

- **Refund:** you gave the money back.
- **Recorded by mistake:** the entry should never have been made.
- **Correction from wiRef:** an accounting correction for an invoice payment.

Give a short reason without personal data. Core adds a new line that undoes the payment. Both lines stay on the record, and the order's open amount grows by the refunded sum. This needs the permission to reverse payments.

The demo _Refund or correct a payment_ walks through it with sample data.
