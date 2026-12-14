// Where customers pay by bank transfer. One place, used by the customer
// portal, the invoice PDF and the deposit email. Override per deployment with
// the BANK_* environment variables if the account ever changes.
export const BANK_DETAILS = {
  accountName: process.env.BANK_ACCOUNT_NAME || "Boatology Marine Services",
  bsb: process.env.BANK_BSB || "067-873",
  accountNumber: process.env.BANK_ACCOUNT_NUMBER || "2218 6022",
  receiptEmail: process.env.BANK_RECEIPT_EMAIL || "marineservices@boatology.com.au",
};
