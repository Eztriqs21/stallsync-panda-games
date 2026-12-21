import { describe, expect, it } from "vitest";
import { parseUpiNotification } from "@/lib/upi-parser";

describe("UPI notification parser — accepted credits", () => {
  it("GPay: extracts body payer and never prepends the app title", () => {
    const r = parseUpiNotification("Google Pay", "Rahul Sharma paid you ₹50");
    expect(r).toMatchObject({ accepted: true, reason: "ACCEPTED", amount: 50, amountPaise: 5000, utr: null, payer: "Rahul Sharma" });
  });

  it("PhonePe: extracts payer, amount and ignores trailing CTA", () => {
    const r = parseUpiNotification("PhonePe", "Priya Nair paid you ₹120. Tap to view.");
    expect(r).toMatchObject({ accepted: true, amount: 120, payer: "Priya Nair" });
  });

  it("Paytm: parses ₹200 credit", () => {
    const r = parseUpiNotification("Paytm", "Amit Verma paid you ₹200");
    expect(r).toMatchObject({ accepted: true, amount: 200, payer: "Amit Verma" });
  });

  it("Amazon Pay title is never prepended to the customer's name", () => {
    const r = parseUpiNotification("Amazon Pay", "Neha Gupta paid you ₹75");
    expect(r.accepted).toBe(true);
    expect(r.payer).toBe("Neha Gupta");
    expect(r.payer).not.toContain("Amazon");
    expect(r.amount).toBe(75);
  });

  it("BHIM: parses clean credit", () => {
    const r = parseUpiNotification("BHIM", "Rohan paid you ₹150 via UPI");
    expect(r).toMatchObject({ accepted: true, amount: 150, payer: "Rohan" });
  });

  it("HDFC SMS: extracts credited amount, strips Avl Bal, preserves leading-zero UTR", () => {
    const r = parseUpiNotification(
      "HDFC Bank",
      "Rs.500.00 credited to a/c XX4321 on 20-12-26 by UPI from NEHA PATEL (UPI Ref No 001234567890). Avl Bal: Rs 12,450.75",
    );
    expect(r.accepted).toBe(true);
    expect(r.amount).toBe(500);
    expect(r.utr).toBe("001234567890");
    expect(typeof r.utr).toBe("string");
    expect(r.payer).toBe("NEHA PATEL");
    expect(r.amount).not.toBe(12450.75);
  });

  it("SBI SMS: supports Indian comma grouping, decimals and multiple suffixes", () => {
    const r = parseUpiNotification(
      "SBI",
      "Your a/c XX1234 credited with Rs 1,250.50 on 20-12-26 by UPI from SUNITA DEVI. UPI Ref No 445566778899. Avl Bal: Rs 45,000.00",
    );
    expect(r).toMatchObject({ accepted: true, amount: 1250.5, amountPaise: 125050, utr: "445566778899", payer: "SUNITA DEVI" });
  });

  it('does NOT reject "paid to your account" as outgoing', () => {
    const r = parseUpiNotification("Bank Alert", "₹499 paid to your account from Rahul");
    expect(r).toMatchObject({ accepted: true, amount: 499, payer: "Rahul" });
  });

  it('accepts "has paid you" phrasing', () => {
    const r = parseUpiNotification("Google Pay", "Rahul has paid you ₹50");
    expect(r).toMatchObject({ accepted: true, amount: 50, payer: "Rahul" });
  });

  it("supports secondary currency format: number followed by INR / rupees", () => {
    expect(parseUpiNotification("Bank", "1,250.50 INR received from Rahul Sharma")).toMatchObject({ accepted: true, amount: 1250.5, payer: "Rahul Sharma" });
    expect(parseUpiNotification("Bank", "500 rupees credited from Meera")).toMatchObject({ accepted: true, amount: 500, payer: "Meera" });
  });

  it("accepts boundary amount ₹50,000 and rounds decimals to paise", () => {
    expect(parseUpiNotification("Bank", "₹50,000.00 credited from Rahul")).toMatchObject({ accepted: true, amount: 50000 });
    expect(parseUpiNotification("Bank", "Rs 49.999 credited from Rahul")).toMatchObject({ accepted: true, amountPaise: 5000 });
  });

  it("strips Available Balance / Current Balance / Bal: variants before amount extraction", () => {
    for (const suffix of [
      "Available Balance: INR 9,000.00",
      "Current Balance Rs. 8,500",
      "Updated Balance: ₹7,500.50",
      "Bal: 6,500.25",
    ]) {
      const r = parseUpiNotification("Bank", `₹100 credited from Rahul. ${suffix}`);
      expect(r.accepted).toBe(true);
      expect(r.amount).toBe(100);
    }
  });

  it("falls back to title + text only when body has no payer", () => {
    const r = parseUpiNotification("Rahul Sharma", "paid you ₹50");
    expect(r).toMatchObject({ accepted: true, payer: "Rahul Sharma" });
  });

  it("never harvests a notification app title as payer", () => {
    const r = parseUpiNotification("Google Pay", "paid you ₹50");
    expect(r.accepted).toBe(true);
    expect(r.payer).toBeNull();
  });

  it("supports UTR labels: UTR, Ref ID, Txn ID, Transaction ID (uppercased, 10–22 chars)", () => {
    expect(parseUpiNotification("Bank", "₹100 credited from Rahul UTR: 001234567890").utr).toBe("001234567890");
    expect(parseUpiNotification("Bank", "₹100 credited from Rahul Ref ID: ab12cd34ef56").utr).toBe("AB12CD34EF56");
    expect(parseUpiNotification("Bank", "₹100 credited from Rahul Txn ID 998877665544").utr).toBe("998877665544");
    expect(parseUpiNotification("Bank", "₹100 credited from Rahul Transaction ID: 11223344556677889900").utr).toBe("11223344556677889900");
  });

  it("does not grab bare phone numbers or 12-digit UTRs as amounts", () => {
    const phone = parseUpiNotification("Bank", "Rs 100 credited from Rahul. Call 9876543210 for help.");
    expect(phone).toMatchObject({ accepted: true, amount: 100 });
    const noAmount = parseUpiNotification("Bank", "9876543210 credited. UPI Ref No 123456789012");
    expect(noAmount).toMatchObject({ accepted: false, reason: "NO_AMOUNT" });
  });

  it("normalizes text for fingerprinting and strips balance noise", () => {
    const a = parseUpiNotification("GPay", "  Rahul   paid you ₹50  Avl Bal: Rs 1,000  ");
    const b = parseUpiNotification("GPay", "Rahul paid you ₹50");
    expect(a.normalizedText).toBe(b.normalizedText);
  });
});

describe("UPI notification parser — mandatory rejection rules", () => {
  const cases: Array<[string, string, string, string]> = [
    ["IS_DEBIT", "HDFC Bank", "Rs.500.00 debited from a/c XX4321 on 20-12-26 to VPA rahul@okaxis. Avl Bal: Rs 10,000", "IS_DEBIT"],
    ["debit word", "Bank", "₹100 debit from your account", "IS_DEBIT"],
    ["you paid", "GPay", "You paid ₹50 to Rahul", "IS_OUTGOING_PAYMENT"],
    ["Sent ₹50", "PhonePe", "Sent ₹50 to Rahul", "IS_OUTGOING_PAYMENT"],
    ["paid to other", "Bank", "₹50 paid to Rahul Sharma", "IS_OUTGOING_PAYMENT"],
    ["failed", "GPay", "Payment of ₹100 failed. Please try again", "NOT_COMPLETED"],
    ["declined", "Bank", "₹100 declined at merchant", "NOT_COMPLETED"],
    ["pending", "Bank", "Payment of ₹100 to Rahul is pending", "STILL_PENDING"],
    ["OTP", "Bank", "123456 is your OTP for payment of ₹50. Do not share", "IS_OTP"],
    ["promo cashback", "Paytm", "₹50 cashback credited to your account! Scratch card inside!", "IS_PROMO_OR_REWARD"],
    ["promo flat", "Paytm", "Flat ₹50 cashback on your next payment", "IS_PROMO_OR_REWARD"],
    ["collect request", "GPay", "Rahul has requested ₹100. Collect request expires in 24h", "IS_REQUEST_OR_MANDATE"],
    ["autopay mandate", "Bank", "Autopay mandate created for ₹499 to Netflix", "IS_REQUEST_OR_MANDATE"],
    ["bill reminder", "Bank", "Bill due reminder: ₹500 payment request from Airtel", "IS_REQUEST_OR_MANDATE"],
  ];
  for (const [label, title, text, reason] of cases) {
    it(`rejects ${label} → ${reason}`, () => {
      const r = parseUpiNotification(title, text);
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe(reason);
    });
  }

  it("rejects empty text as EMPTY_MESSAGE", () => {
    expect(parseUpiNotification("Google Pay", "")).toMatchObject({ accepted: false, reason: "EMPTY_MESSAGE" });
    expect(parseUpiNotification("", "")).toMatchObject({ accepted: false, reason: "EMPTY_MESSAGE" });
  });

  it("requires a positive credit keyword", () => {
    expect(parseUpiNotification("Bank", "₹500 from Rahul on 20-12-26")).toMatchObject({ accepted: false, reason: "NO_CREDIT_KEYWORD" });
  });

  it("requires a currency-anchored amount", () => {
    expect(parseUpiNotification("Bank", "500 received from Rahul")).toMatchObject({ accepted: false, reason: "NO_AMOUNT" });
    expect(parseUpiNotification("Bank", "Amount 500 credited from Rahul")).toMatchObject({ accepted: false, reason: "NO_AMOUNT" });
  });

  it("rejects amount 0 and > 50000", () => {
    expect(parseUpiNotification("Bank", "₹0 credited from Rahul")).toMatchObject({ accepted: false, reason: "AMOUNT_OUT_OF_RANGE" });
    expect(parseUpiNotification("Bank", "₹50,001 credited from Rahul")).toMatchObject({ accepted: false, reason: "AMOUNT_OUT_OF_RANGE" });
    expect(parseUpiNotification("Bank", "₹99,999.00 received from Rahul")).toMatchObject({ accepted: false, reason: "AMOUNT_OUT_OF_RANGE" });
  });

  it("rejects an Avl Bal-only message and never treats balance as payment", () => {
    expect(parseUpiNotification("Bank", "Avl Bal: Rs 12,450.75").accepted).toBe(false);
    const only = parseUpiNotification("Bank", "Available Balance: Rs 12,450.75");
    expect(only.accepted).toBe(false);
    expect(only.reason).toBe("NO_CREDIT_KEYWORD");
  });
});
