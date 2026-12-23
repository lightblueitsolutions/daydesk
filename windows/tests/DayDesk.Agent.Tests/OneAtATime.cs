using Xunit.Sdk;
using Xunit.v3;

// Some of them open windows, and only one window can be in front.
[assembly: Parallelization(Mode = ParallelMode.None)]
