/**
 * The door's city picker: a city found as you type, the way Watchfire picks one. The list follows the
 * prompt line a beat behind it, biggest cities first; the arrows choose and Enter goes. Enter
 * on a line the list has not caught up with is the typed `through` command for that line.
 */
import { CITY_QUERY_MIN, searchCities, warmCities, type City } from "@elsewhere/player";
import { useEffect, useRef, useState } from "react";
import { clampRow } from "./Keys.js";
import { PickerFrame } from "./Picker.js";

/** How long typing may pause before the list is searched. */
const WAIT_MS = 120;
const SHOWN = 8;

export interface DoorPickerProps {
  /** A city chosen from the list. */
  onPick: (city: City) => void;
  /** A line the list has not answered: to be searched as `through <city>` would. */
  onSearch: (text: string) => void;
  onBack: () => void;
}

/** The cities found for a query, or null when the list itself could not be read. */
interface Found {
  for: string;
  cities: City[] | null;
}

const NOTHING: Found = { for: "", cities: [] };

export function DoorPicker({ onPick, onSearch, onBack }: DoorPickerProps) {
  const [query, setQuery] = useState("");
  /** The cities found, and the query they answer, which trails `query` by the wait. */
  const [found, setFound] = useState<Found>(NOTHING);
  const [chosen, setChosen] = useState(0);
  /** Set once the screen has picked or gone back, so nothing late can act again. */
  const done = useRef(false);
  const cities = found.cities ?? [];
  const row = (i: number) => clampRow(i, cities.length);
  const selected = row(chosen);

  const leave = (then: () => void) => {
    if (done.current) return;
    done.current = true;
    then();
  };

  useEffect(() => {
    warmCities();
    return () => void (done.current = true);
  }, []);

  useEffect(() => {
    setChosen(0);
    if (query.trim().length < CITY_QUERY_MIN) return setFound(NOTHING);
    const timer = setTimeout(() => {
      void searchCities(query, SHOWN)
        .then((cities): Found => ({ for: query, cities }))
        .catch((): Found => ({ for: query, cities: null }))
        .then((f) => !done.current && setFound(f));
    }, WAIT_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const submit = (typed: string) => {
    if (!typed.trim()) return leave(onBack);
    const city = typed === found.for ? cities[selected] : undefined;
    leave(() => (city ? onPick(city) : onSearch(typed)));
  };

  const note =
    found.for !== query
      ? null
      : found.cities === null
        ? (["#e55", "The list of cities could not be read."] as const)
        : cities.length === 0
          ? (["#7a7a7a", "No city by that name is known. Try a bigger one nearby."] as const)
          : null;
  return (
    <PickerFrame
      title="THROUGH THE DOOR"
      intro="Nobody has been through this door this week: where it leads is yours to choose, for everyone after you until the week turns. Type a few letters of a city and it is found; a region or country after a comma tells one from another, as in Portland, Oregon, United States."
      prompt="to> "
      placeholder="Portland, Oregon, United States"
      onInput={setQuery}
      onSubmit={submit}
      rows={cities.map((c) => ({ key: `${c.label}${c.lat}`, label: c.label }))}
      selected={selected}
      note={note}
      enter="go"
      onBack={() => leave(onBack)}
      onChoose={setChosen}
    />
  );
}
