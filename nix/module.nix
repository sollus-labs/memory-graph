self:
{ config, lib, pkgs, ... }:
let
  cfg = config.services.memory-graph;
  defaultPackage = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
in {
  options.services.memory-graph = {
    enable = lib.mkEnableOption "the memory-graph read-only knowledge graph UI";

    package = lib.mkOption {
      type = lib.types.package;
      default = defaultPackage;
      defaultText = lib.literalExpression "memory-graph flake package";
      description = "Package providing the memory-graph executable.";
    };

    host = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1";
      description = "Address for the HTTP server to bind.";
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 8788;
      description = "TCP port for the HTTP server.";
    };

    knowledgeDir = lib.mkOption {
      type = lib.types.path;
      description = "Markdown vault directory. The service never writes here.";
    };

    memoryMax = lib.mkOption {
      type = lib.types.str;
      default = "64M";
      description = "systemd MemoryMax for the service.";
    };

    cpuQuota = lib.mkOption {
      type = lib.types.str;
      default = "10%";
      description = "systemd CPUQuota for the service.";
    };

    user = lib.mkOption {
      type = lib.types.str;
      default = "memory-graph";
      description = "User account that runs the service.";
    };

    group = lib.mkOption {
      type = lib.types.str;
      default = "memory-graph";
      description = "Group that runs the service.";
    };

    openFirewall = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Whether to open the service port in the firewall.";
    };
  };

  config = lib.mkIf cfg.enable {
    users.groups.${cfg.group} = lib.mkIf (cfg.group == "memory-graph") { };

    users.users.${cfg.user} = lib.mkIf (cfg.user == "memory-graph") {
      isSystemUser = true;
      group = cfg.group;
    };

    systemd.services.memory-graph = {
      description = "memory-graph knowledge vault explorer";
      after = [ "network-online.target" "tailscaled.service" ];
      wants = [ "network-online.target" ];
      wantedBy = [ "multi-user.target" ];
      unitConfig.ConditionPathExists = cfg.knowledgeDir;
      serviceConfig = {
        ExecStart = lib.concatStringsSep " " [
          "${cfg.package}/bin/memory-graph"
          "--host ${lib.escapeShellArg cfg.host}"
          "--port ${toString cfg.port}"
          "--knowledge-dir ${lib.escapeShellArg (toString cfg.knowledgeDir)}"
        ];
        User = cfg.user;
        Group = cfg.group;
        ReadOnlyPaths = [ cfg.knowledgeDir ];
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        NoNewPrivileges = true;
        MemoryMax = cfg.memoryMax;
        CPUQuota = cfg.cpuQuota;
        Restart = "on-failure";
      };
    };

    networking.firewall.allowedTCPPorts = lib.mkIf cfg.openFirewall [ cfg.port ];
  };
}
