// Pure SVG builders shared by the poster renderer (server) and the editor
// preview (client): single source of truth for every badge style.
//
// The implementation lives in ./badge-svg/, one module per badge family; this
// barrel keeps the historic import path stable for every consumer.

export * from "./badge-svg/core"
export * from "./badge-svg/primitives"
export * from "./badge-svg/genre-basic"
export * from "./badge-svg/genre-styles"
export * from "./badge-svg/notch"
export * from "./badge-svg/editorial-credits"
export * from "./badge-svg/costola"
export * from "./badge-svg/gigante-misura"
export * from "./badge-svg/text-logo"
export * from "./badge-svg/top-badges"
export * from "./badge-svg/award-laurel"
export * from "./badge-svg/quality-standard"
export * from "./badge-svg/quality-naked"
export * from "./badge-svg/gradient-mark"
export * from "./badge-svg/strip"
export * from "./badge-svg/age-emphasis"
export * from "./badge-svg/age-artwork"
export * from "./badge-svg/house"
