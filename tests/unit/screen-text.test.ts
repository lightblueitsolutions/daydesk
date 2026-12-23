import { expect, it } from "vitest";
import { inOneLine, piecesOf, searchAddress } from "@/modules/screen-text/found";

it("marks the words as the search finds them", () => {
  expect(piecesOf("A Shipping\nBill: no", "shipping bill")).toEqual(["A ", "Shipping\nBill", ": no"]);
  expect(piecesOf("SB-77120 and sb 77121", "sb-771")).toEqual(["", "SB-771", "20 and ", "sb 771", "21"]);
  expect(piecesOf("reshipping", "shipping")).toEqual(["reshipping"]);
  expect(piecesOf("a (b) [c]", "b")).toEqual(["a (", "b", ") [c]"]);
  expect(piecesOf("anything", "  .* ")).toEqual(["anything"]);
  expect(piecesOf("काल कुल", "कुल")).toEqual(["काल ", "कुल", ""]);
  expect(piecesOf("Größe und бланк", "größe")).toEqual(["", "Größe", " und бланк"]);
});

it("shows lines as one, and says where the text goes on", () => {
  expect(inOneLine({ text: "ICEGATE\n\n  Shipping bill \n", cut: false })).toBe("ICEGATE · Shipping bill");
  expect(inOneLine({ text: "x".repeat(200), cut: true })).toBe(`… ${"x".repeat(200)} …`);
});

it("keeps what was typed in the address", () => {
  expect(searchAddress("a & b")).toBe("/mon-ocr?q=a+%26+b");
  expect(searchAddress("bill", 2)).toBe("/mon-ocr?q=bill&page=2");
});
