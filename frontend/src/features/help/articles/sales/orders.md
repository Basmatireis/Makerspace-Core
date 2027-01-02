Every charge in the makerspace is an **order**. This page explains how an order moves from a finished job to a paid record.

## Where orders come from

There are no counter sales. A sale always belongs to an order, and an order usually starts from a finished job.

- On the **Orders** page, **Review jobs** lists finished jobs that are on no order yet, grouped by customer. Tick the jobs and create the orders; you get one draft per customer.
- On a draft order, **Add item** shows the finished jobs of its customer that are on no order yet; add one or all. Type to search them and the inventory together. What you typed can also become a custom line with your own price.
- **New order** starts an empty draft by hand. Use it for something sold from stock or a custom item.

You need the permission to write orders to create and change them. Review jobs also needs access to jobs.

## The life of an order

1. **Draft.** You can still add, remove and refresh items, and change the customer. The price of a job item comes from the job. If the job changed after you added it, the order shows a warning; use **Refresh prices from the jobs**.
2. **Finalized.** Prices and items are frozen, the jobs are reserved for this order and stock items leave inventory. The full total is now outstanding until it is paid.
3. **Paid.** The payments cover the total. A paid order moves to the Paid tab.

A draft can also be cancelled. You find **Cancel draft** in the menu at the end of the order's row.

## Discounts and other price changes

On a draft, click an item to open it. There you change its quantity and price and give a discount or an extra. **Change the total** in the **Price** step does the same for the whole order. Choose a percentage, an amount or a fixed price, and enter a reason.

Core shows the new amount while you type, but nothing is saved until you press **Apply**. **Cancel** drops what you typed. The items come first, then the total.

**Price group** in the **Price** step picks another price group for this one order.

You need the permission to change prices for this. Once the order is finalized, nothing changes any more.

## From price to receipt

The card next to the items leads from top to bottom, always with **Next**:

1. **Price.** Check the total. Everything can still be changed.
2. **Method.** Cash, card, an invoice, or **Pay later**.
3. **Payment.** The line above the button says what Next does. Here the order is finalized, together with the payment if there is one.
4. **Receipt.** Print the receipt for the customer.

A finished step folds to one line; **Change** goes back to it. After **Pay later** or a part payment, the order waits at **Method** until the rest is paid.

## Changing a finalized order

A finalized order is never edited. If something was wrong, use **Correct order** or **Create replacement draft** in the order's menu on the Orders list. A replacement is a new draft that you change and then commit. At that moment the original is reversed and its payments move over to the replacement.

## The tabs

- **Open** holds drafts and orders that are not paid yet.
- **Needs attention** collects orders that are overdue, changed since billing, waiting for an invoice, partly paid or old drafts.
- **Paid** and **Cancelled** are the finished ones.

Try the _Sales & payments tour_ to see these parts, or the demo _Bill a finished job and take payment_ to do it yourself with sample data.
