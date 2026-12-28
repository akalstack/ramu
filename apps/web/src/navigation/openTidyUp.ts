/** Asks for groups and shows them to change or apply, from wherever it is chosen (see TidyUpHost). */
export const openTidyUp = () => window.dispatchEvent(new Event('ramu:tidy-up'))
