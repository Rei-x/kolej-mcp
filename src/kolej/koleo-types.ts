export interface Station {
  id: number;
  name: string;
  name_slug: string;
  latitude: number;
  longitude: number;
  hits: number;
  ibnr: number | null;
  city: string;
  region: string;
  country: string;
  is_group: boolean;
  transport_mode?: "rail" | "bus" | null;
}

export interface Brand {
  id: number;
  name: string;
  display_name: string;
  logo_text: string;
  color: string;
  carrier_id: number;
  is_commercial: boolean;
}

export interface Carrier {
  id: number;
  name: string;
  short_name: string;
  slug: string;
  legal_name: string;
}

export interface Discount {
  id: number;
  name: string;
  passenger_percentage: number;
  rank: number;
}

export interface Stop {
  station_id: number;
  arrival: string;
  departure: string;
  commercial_brand_id: number;
  train_nr: number | null;
  platform: string | null;
  track: string | null;
  for_boarding: boolean;
  for_alighting: boolean;
  request_stop: boolean;
}

export interface TrainLeg {
  train_id: number;
  train_nr: number;
  train_name: string;
  train_full_name: string;
  operating_day: string;
  commercial_brand_id: number;
  origin_station_id: number;
  destination_station_id: number;
  departure: string;
  arrival: string;
  duration: number;
  departure_platform: string | null;
  departure_track: string | null;
  arrival_platform: string | null;
  arrival_track: string | null;
  stops_before_leg: Stop[];
  stops_in_leg: Stop[];
  stops_after_leg: Stop[];
}

/** Odcinek pieszy między stacjami nie ma pól pociągu. */
export type Leg = TrainLeg | { train_id?: undefined; [key: string]: unknown };

export interface Connection {
  uuid: string;
  departure: string;
  arrival: string;
  origin_station_id: number;
  destination_station_id: number;
  duration: number;
  changes: number;
  legs: Leg[];
}

export interface PriceQuote {
  price: string;
  uncertain: boolean;
  purchasable: boolean;
  purchasable_errors: { type: string; value: string }[];
  needs_document: boolean;
}

export type Price =
  | { available: true; quote: PriceQuote }
  | { available: false; reason: string };

export interface TimetableEntry {
  arrival: string | null;
  departure: string | null;
  stations: {
    id: number;
    train_id: number;
    operating_day: string;
    slug: string;
    name: string;
  }[];
  train_full_name: string;
  brand_id: number;
  platform: string | null;
  track: string | null;
}

export interface TrainTimetable {
  train_id: number;
  train_nr: number;
  train_name: string;
  train_full_name: string;
  operating_day: string;
  commercial_brand_id: number;
  stops: Stop[];
}

export type SeatState = "FREE" | "RESERVED" | "BLOCKED";

export interface Seat {
  carriage_nr: string;
  seat_nr: string;
  special_compartment_type_id: number | null;
  state: SeatState;
  /** 1 okno, 2 korytarz, 7 środek. */
  placement_id: number | null;
}

export interface SeatMap {
  special_compartment_types: { id: number; name: string; icon?: string }[];
  seats: Seat[];
}

export interface Session {
  accessToken: string;
  refreshToken?: string;
  /** Czas epoch w ms. */
  expiresAt?: number;
}
