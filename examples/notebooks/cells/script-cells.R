# %% [markdown]
# A script split into cells by `# %%` markers, as in VS Code's interactive window.
# The second cell reads `rates`, which only the third one defines.

# %%
growth <- 100 * (1 + rates)

# %%
rates <- c(0.01, 0.02, 0.03)

# %%
print(growth)
