{
  description = "Read-only 3D knowledge graph explorer for Markdown vaults";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-24.11";

  outputs = { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in {
      packages = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          memory-graph = pkgs.stdenv.mkDerivation {
            pname = "memory-graph";
            version = "0.1.0";
            src = self;
            nativeBuildInputs = [ pkgs.makeWrapper ];
            dontBuild = true;
            installPhase = ''
              runHook preInstall
              mkdir -p $out/share/memory-graph/web $out/bin
              cp -r memory_graph $out/share/memory-graph/
              cp web/index.html web/app.js web/favicon.svg $out/share/memory-graph/web/
              cp -r web/graph web/ui web/styles $out/share/memory-graph/web/
              makeWrapper ${pkgs.python3}/bin/python3 $out/bin/memory-graph \
                --add-flags "-m memory_graph" \
                --prefix PYTHONPATH : $out/share/memory-graph \
                --set MEMORY_GRAPH_WEB_DIR $out/share/memory-graph/web
              runHook postInstall
            '';
            meta = with pkgs.lib; {
              description = "Read-only 3D knowledge graph explorer for Markdown vaults";
              mainProgram = "memory-graph";
              platforms = platforms.unix;
            };
          };
        in {
          inherit memory-graph;
          default = memory-graph;
        });

      apps = forAllSystems (system: {
        default = {
          type = "app";
          program = "${self.packages.${system}.default}/bin/memory-graph";
        };
      });

      nixosModules.default = import ./nix/module.nix self;

      checks = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in {
          package = self.packages.${system}.default;
          unit-tests = pkgs.stdenv.mkDerivation {
            pname = "memory-graph-tests";
            version = "0.1.0";
            src = self;
            nativeBuildInputs = [ pkgs.python3 ];
            dontBuild = true;
            doCheck = true;
            checkPhase = ''
              python3 -m unittest tests.test_memory_graph
            '';
            installPhase = ''
              mkdir -p $out
              echo ok > $out/ok
            '';
          };
          frontend-tests = pkgs.runCommand "memory-graph-frontend-tests" {
            nativeBuildInputs = [ pkgs.nodejs ];
          } ''
            cp -r ${self}/web $TMPDIR/web
            cp -r ${self}/tests-js $TMPDIR/tests-js
            cd $TMPDIR
            node --test tests-js/*.test.mjs
            mkdir -p $out
            echo ok > $out/ok
          '';
        });
    };
}
