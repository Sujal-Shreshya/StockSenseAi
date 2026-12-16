"""Every .py file in this folder is imported, so a new strategy is just a new file."""
import importlib
import pkgutil

from .base import REGISTRY

for module in pkgutil.iter_modules(__path__):
    importlib.import_module(f"{__name__}.{module.name}")
