/**
 * Editor/checker-only config (nothing at runtime reads this file:
 * runtime/compile.ts passes its own compiler options). The custom
 * quickzshSvelteHTML namespace means host tags like <marquee> are not DOM
 * elements, so the DOM a11y warning for them is spurious here.
 *
 * `const_tag_deprecated` is new in svelte 5.63 (`{@const}` in runes mode);
 * migrating those tags is a separate pass, and filtering keeps the
 * svelte-check gate at 0 errors / 0 warnings as it was on 5.57.2.
 */
export default {
	compilerOptions: {
		warningFilter: (warning) =>
			warning.code !== "a11y_distracting_elements" && warning.code !== "const_tag_deprecated",
	},
};
