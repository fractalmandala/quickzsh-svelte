/**
 * Editor/checker-only config (nothing at runtime reads this file:
 * runtime/compile.ts passes its own compiler options). The custom
 * quickzshSvelteHTML namespace means host tags like <marquee> are not DOM
 * elements, so the DOM a11y warning for them is spurious here.
 */
export default {
	compilerOptions: {
		warningFilter: (warning) => warning.code !== "a11y_distracting_elements",
	},
};
