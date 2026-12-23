using System.Net.NetworkInformation;
using DayDesk.Agent.Core;
using Windows.Networking.Connectivity;

namespace DayDesk.Agent.Watching;

/// <summary>Which networks this PC is on, and whether there is internet.</summary>
internal static class Connections
{
    private const uint Cable = 6;
    private const uint Wifi = 71;

    public static (IReadOnlyList<NetworkNow> Networks, bool HasInternet) Now()
    {
        // Programs that make a small network inside the PC have no way out on it.
        var leadOut = NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up && n.GetIPProperties().GatewayAddresses.Count > 0)
            .Select(n => Guid.TryParse(n.Id, out var id) ? id : Guid.Empty).ToHashSet();
        var networks = new List<NetworkNow>();
        var hasInternet = false;
        foreach (var one in NetworkInformation.GetConnectionProfiles())
        {
            var level = one.GetNetworkConnectivityLevel();
            hasInternet |= level == NetworkConnectivityLevel.InternetAccess;
            if (level == NetworkConnectivityLevel.None || one.NetworkAdapter is not { } adapter || !leadOut.Contains(adapter.NetworkAdapterId))
            {
                continue;
            }

            if (adapter.IanaInterfaceType is Cable or Wifi)
            {
                var kind = adapter.IanaInterfaceType == Wifi ? ConnectionKind.Wifi : ConnectionKind.Cable;
                networks.Add(new NetworkNow($"{adapter.NetworkAdapterId}|{one.ProfileName}", kind, one.ProfileName));
            }
        }

        return (networks, hasInternet);
    }
}
