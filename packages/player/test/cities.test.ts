import { describe, expect, test } from "bun:test";
import { nearestCity, searchCities } from "../src/cities.js";

describe("cities", () => {
  test("a pick that is kept takes only names that begin as typed, accents or none", async () => {
    expect(await searchCities("ortland", 6, true)).toEqual([]);
    expect((await searchCities("ortland", 6)).length).toBeGreaterThan(0);
    expect((await searchCities("zurich", 1, true))[0]?.name).toBe("Zürich");
  });

  test("a name finds the city, biggest first; a region after a comma narrows it", async () => {
    const [edinburgh] = await searchCities("edinburgh");
    expect(edinburgh?.label).toBe("Edinburgh, Scotland, United Kingdom");
    const portlands = await searchCities("portland");
    expect(portlands[0]?.label).toBe("Portland, Oregon, United States");
    const [maine] = await searchCities("portland, maine");
    expect(maine?.label).toBe("Portland, Maine, United States");
    expect((await searchCities(maine!.label))[0]).toEqual(maine);
    const [sao] = await searchCities("sao paulo");
    expect(sao?.name).toBe("São Paulo");
    expect(await searchCities("")).toEqual([]);
    expect(await searchCities("zzzzqqq")).toEqual([]);
    expect(await searchCities("n")).toEqual([]); // one letter is no name
    expect((await searchCities("ed"))[0]?.name).toBe("Edmonton");
  });

  test("the nearest city to a point, and how far its heart is", async () => {
    const pearl = await nearestCity({ lat: 45.5265, lng: -122.6826 });
    expect(pearl?.city.label).toBe("Portland, Oregon, United States");
    expect(pearl!.meters).toBeLessThan(3000);
    // across the date line, the nearer city is on the other side
    const dateLine = await nearestCity({ lat: -18.1, lng: 179.99 });
    expect(dateLine?.city.countryCode).toBe("FJ");
  });
});
