# Marvel Fusion Challenge: Optimize Fuel Compression

## Objective

Find simulation settings that maximize the compression of fusion fuel using the **MULTI-IFE** simulation code, and build an AI-assisted interface that helps a physicist explore and evaluate those settings.

## The problem

In laser-driven fusion, lasers irradiate a small spherical fuel target from all sides, compressing it inward until the fuel becomes extremely dense. Target and simulation settings create a large parameter space, making it impractical to test every combination.

The challenge models this process in **one dimension**, assuming spherical symmetry. A radial line from the center to the surface represents the entire sphere, allowing MULTI-IFE to simulate the compression process in 1D.

## What to build

Create a working environment for a physicist that connects hypotheses, simulation runs, and results:

1. **Express hypotheses:** A physicist describes ideas and hypotheses in plain language.
2. **Run simulations:** AI agents translate those ideas into simulation configurations and launch MULTI-IFE runs. Machine learning can support the exploration of the parameter space.
3. **Inspect results:** Visualize and track simulation results so the physicist can compare outcomes and guide further exploration.
4. **Keep the physicist involved:** Allow the physicist to intervene and steer the workflow as findings emerge.

The scientific objective is to identify the settings that achieve the greatest fuel compression. The supporting interface and agent workflow should be useful to a physicist conducting that search.

## Constraints

- **Use MULTI-IFE** to compute the physics.
- **Stay within the provided parameter list.** Parameters fall into three categories:
  - **Fixed:** Must remain unchanged. The presentation identifies the laser as fixed.
  - **Ranged:** May vary only within specified bounds. The presentation gives ablator (outer shell) thickness of **5–200 µm** as an example.
  - **Free:** Have no organizer-imposed limits. The presentation gives the simulation time step as an example and notes that the code can choose it automatically.
- Beyond these requirements, the interface and exploration approach are open to the team.

The presentation refers to a separate full brief in the Discord channel for the complete parameter list. The examples above do not constitute that full list.

## Evaluation priorities

1. **Compression:** The maximum fuel compression achieved; this is the primary goal.
2. **Setup:** The usefulness of the interface and agent workflow for a physicist.
3. **Next steps:** How the approach can scale to more parameters, more computing resources, and greater autonomy.
