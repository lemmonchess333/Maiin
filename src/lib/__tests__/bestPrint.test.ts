// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { printLabels, renderBestPrint } from "../bestPrint";

const best = { seconds: 1485, meters: 5000, previousSeconds: 1512 };
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("record artwork", () => {
  it("uses a matched effort and honours both privacy choices", () => {
    expect(printLabels(best, "km", true)).toEqual({
      distance: "5K",
      time: "24:45",
      pace: "4:57 /km",
      improvement: "27s faster than 25:12",
    });
    expect(printLabels(best, "mi", false)).toMatchObject({
      pace: "7:58 /mi",
      improvement: "",
    });
    expect(
      printLabels({ ...best, previousSeconds: undefined }, "km", true)
        .improvement
    ).toBe("");
  });
  it("exports only new PNG pixels and revokes the photo URL", async () => {
    const gradient = { addColorStop: vi.fn() };
    const drawImage = vi.fn();
    const context = new Proxy(
      { drawImage, createLinearGradient: () => gradient },
      { get: (obj, key) => Reflect.get(obj, key) ?? vi.fn() }
    );
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = 2000;
        naturalHeight = 1500;
        decode = async () => {};
      }
    );
    vi.stubGlobal("Path2D", class {});
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:selected"),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as unknown as CanvasRenderingContext2D
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
      function (this: HTMLCanvasElement, callback, mime) {
        expect([this.width, this.height, mime]).toEqual([
          1080,
          1350,
          "image/png",
        ]);
        callback(new Blob(["pixels"], { type: mime }));
      }
    );
    const exported = await renderBestPrint(
      best,
      "km",
      true,
      new File(["location metadata"], "private-city.jpg")
    );
    expect(drawImage).toHaveBeenCalledWith(
      expect.anything(),
      400,
      0,
      1200,
      1500,
      0,
      0,
      1080,
      1350
    );
    expect(exported.name).toBe("Tropos-5K.png");
    expect(exported.size).toBe(6);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:selected");
  });
});
