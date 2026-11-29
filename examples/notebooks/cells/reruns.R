# %% [markdown]
# Cells that change their result when they run again, as in an interactive session where plots stay open.

# %%
plot(mtcars$wt, mtcars$mpg)

# %%
# draws onto the plot of the cell above, once more with each rerun
abline(lm(mpg ~ wt, data = mtcars))

# %%
set.seed(1)

# %%
# advances the random seed: each rerun draws other numbers
sample(1:10, 3)
